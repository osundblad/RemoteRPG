package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.HeavyWork;
import se.eris.rrpg.remoterpg.service.HeavyWorkProbe;

import java.io.IOException;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** How much of large answers is kept for those who read them, in all and for each user. */
class LargeAnswersTests {

    private static final int MB = 1024 * 1024;
    private static final String REFUSED = "Too many large answers under way; try again in a moment";
    private static final GeneratorUser ANN = user("ann");
    private static final GeneratorUser BEN = user("ben");
    private static final GeneratorUser CAT = user("cat");

    private final HeavyWork heavy = HeavyWorkProbe.heavyWork(Duration.ZERO);
    private final LargeAnswers answers = LargeAnswersProbe.answers(heavy, 12L * MB);

    private static GeneratorUser user(String name) {
        return new GeneratorUser(new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM), name);
    }

    @AfterEach
    void noRequest() {
        RequestContextHolder.resetRequestAttributes();
    }

    /** A request of its own, which goes on until {@link #done}. */
    private static MockHttpServletRequest begin() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        return request;
    }

    private void done(MockHttpServletRequest request) {
        answers.afterCompletion(request, new MockHttpServletResponse(), new Object(), null);
    }

    /** A request that is sent a text of so many megabytes. */
    private MockHttpServletRequest ask(GeneratorUser user, int megabytes) {
        MockHttpServletRequest request = begin();
        answers.of(user, () -> 0, () -> "x".repeat(megabytes * MB - 2));
        return request;
    }

    @Test
    void theAnswerIsTheWorksJson() throws IOException {
        begin();
        ResponseEntity<InputStreamResource> small = answers.of(ANN, () -> 0, () -> new int[]{1, 2});

        assertThat(small.getHeaders().getContentType()).isEqualTo(MediaType.APPLICATION_JSON);
        assertThat(small.getHeaders().getContentLength()).isEqualTo(5);
        assertThat(small.getHeaders().getConnection()).isEmpty();
        assertThat(small.getBody()).isNotNull();
        assertThat(small.getBody().getInputStream()).hasContent("[1,2]");
        assertThat(answers.of(ANN, () -> 0, () -> "x".repeat(MB)).getHeaders().getConnection())
                .containsExactly("close");
    }

    @Test
    void oneUserMayHaveHalfOfWhatThereIsRoomFor_untilTheirAnswersAreSent() {
        MockHttpServletRequest first = ask(ANN, 3);
        ask(ANN, 3);

        refused(() -> ask(ANN, 1), HttpStatus.TOO_MANY_REQUESTS, REFUSED);
        ask(BEN, 1);
        done(first);
        done(first); // given back once
        ask(ANN, 3);

        assertThat(answers.underWay()).isEqualTo(7L * MB);
    }

    @Test
    void allTogetherMayHaveNoMoreThanThereIsRoomFor() {
        MockHttpServletRequest anns = ask(ANN, 5);
        ask(BEN, 5);

        refused(() -> ask(CAT, 3), HttpStatus.TOO_MANY_REQUESTS, REFUSED);
        done(anns);
        ask(CAT, 3);

        assertThat(answers.underWay()).isEqualTo(8L * MB);
    }

    @Test
    void aSmallAnswerIsSentHoweverMuchIsUnderWay() {
        ask(ANN, 6);
        ask(BEN, 6);

        begin();
        assertThat(answers.of(ANN, () -> 0, () -> "small").getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(answers.underWay()).isEqualTo(12L * MB);
    }

    /** Or a project larger than a small server has room for could never be read. */
    @Test
    void oneLargerThanAllTheRoomIsSentWhenNothingElseIs() {
        MockHttpServletRequest huge = ask(ANN, 20);

        refused(() -> ask(BEN, 1), HttpStatus.TOO_MANY_REQUESTS, REFUSED);
        done(huge);
        ask(BEN, 1);
    }

    @Test
    void oneKnownToBeTooLargeIsRefusedBeforeItIsMade() {
        ask(ANN, 5);
        AtomicBoolean made = new AtomicBoolean();

        refused(() -> answers.of(ANN, () -> 2L * MB, () -> {
            made.set(true);
            return "x";
        }), HttpStatus.TOO_MANY_REQUESTS, REFUSED);

        assertThat(made).isFalse();
    }

    /** Else the client would be told that what is saved was not. */
    @Test
    void aChangeOnceDoneIsAnsweredHoweverLargeTheAnswerIs() {
        ask(ANN, 5);

        begin();
        assertThat(answers.ofChange(ANN, 100, () -> "x".repeat(8 * MB)).getStatusCode()).isEqualTo(HttpStatus.OK);
    }

    @Test
    void workThatFailsKeepsNoRoom() {
        begin();
        assertThatThrownBy(() -> answers.of(ANN, () -> 5L * MB, () -> {
            throw new IllegalStateException("failed");
        })).hasMessage("failed");

        assertThat(answers.underWay()).isZero();
    }
}
