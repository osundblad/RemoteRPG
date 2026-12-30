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
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.HeavyWork;
import se.eris.rrpg.remoterpg.service.HeavyWorkProbe;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Stream;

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
    private final LargeAnswers answers = LargeAnswersProbe.answers(heavy, 32L * MB);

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
        assertThat(small.getBody().getInputStream()).hasBinaryContent("[1,2]".getBytes(StandardCharsets.US_ASCII));
        assertThat(answers.of(ANN, () -> 0, () -> "x".repeat(MB)).getHeaders().getConnection())
                .containsExactly("close");
    }

    @Test
    void oneUserMayHaveHalfTheRoomBesideOthers_untilTheirAnswersAreSent() {
        ask(BEN, 1);
        MockHttpServletRequest first = ask(ANN, 8);
        ask(ANN, 8);

        refused(() -> ask(ANN, 1), HttpStatus.TOO_MANY_REQUESTS, REFUSED);
        done(first);
        done(first); // given back once
        ask(ANN, 8);

        assertThat(answers.underWay()).isEqualTo(17L * MB);
    }

    @Test
    void whoIsAloneMayHaveAllThatIsShared() {
        ask(ANN, 12);
        ask(ANN, 12);

        refused(() -> ask(ANN, 1), HttpStatus.TOO_MANY_REQUESTS, REFUSED);
    }

    /** A guest counts for the campaign's owner, who has something left however many of them read slowly. */
    @Test
    void thoseWhoCountForSomebodyMayHaveAQuarterTogether() {
        GeneratorUser guest = user(null);
        refused(() -> ask(guest, 9), HttpStatus.INSUFFICIENT_STORAGE,
                "This is more than the server can send at once");
        MockHttpServletRequest first = ask(guest, 5);
        ask(user(null), 3);

        refused(() -> ask(guest, 1), HttpStatus.TOO_MANY_REQUESTS, REFUSED);
        ask(BEN, 1);
        ask(ANN, 8);
        done(first);
        ask(guest, 5);

        assertThat(answers.underWay()).isEqualTo(17L * MB);
    }

    /** Those who fill what is shared do not keep others from an answer of a common size. */
    @Test
    void someRoomIsKeptForThoseWhoHaveNothingUnderWay() {
        MockHttpServletRequest anns = ask(ANN, 14);
        ask(BEN, 10);

        refused(() -> ask(CAT, 3), HttpStatus.TOO_MANY_REQUESTS, REFUSED);
        ask(CAT, 2);
        refused(() -> ask(CAT, 2), HttpStatus.TOO_MANY_REQUESTS, REFUSED);
        done(anns);
        ask(CAT, 3);

        assertThat(answers.underWay()).isEqualTo(15L * MB);
    }

    @Test
    void aSmallAnswerIsSentHoweverMuchIsUnderWay() {
        ask(ANN, 24);

        begin();
        assertThat(answers.of(ANN, () -> 0, () -> "small").getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(answers.underWay()).isEqualTo(24L * MB);
    }

    @Test
    void oneThatThereIsNeverRoomForIsRefusedForGood() {
        refused(() -> ask(ANN, 25), HttpStatus.INSUFFICIENT_STORAGE, "This is more than the server can send at once");
        assertThat(answers.underWay()).isZero();
    }

    /** What it is made of may be written many times as long: a control character takes six. */
    @Test
    void oneThatGrowsPastTheRoomIsStoppedAsItIsWritten() {
        String controls = String.valueOf((char) 1).repeat(2 * MB);
        AtomicInteger written = new AtomicInteger();
        Iterator<String> texts = Stream.generate(() -> controls).limit(100).peek(_ -> written.incrementAndGet())
                .iterator();

        begin();
        refused(() -> answers.of(ANN, () -> 2L * MB, () -> Map.of("texts", texts)), HttpStatus.INSUFFICIENT_STORAGE,
                "This is more than the server can send at once");

        assertThat(written).hasValueLessThan(4);
        assertThat(answers.underWay()).isZero();
    }

    @Test
    void whatItIsMadeOfIsCountedUntilItIsWritten() {
        begin();
        List<Long> underWay = new ArrayList<>();
        answers.of(ANN, () -> 5L * MB, () -> Stream.of(1, 2, 3).peek(_ -> underWay.add(answers.underWay())).iterator());

        assertThat(underWay).allMatch(bytes -> bytes >= 5L * MB).hasSize(3);
        assertThat(answers.underWay()).as("the answer itself is small").isZero();
    }

    /** Its place is given back with its work, but not before the answer is written. */
    @Test
    void theAnswerIsWrittenWithTheUsersPlace() {
        begin();
        AtomicBoolean written = new AtomicBoolean();
        answers.of(ANN, () -> 0, () -> Stream.of(1).peek(_ -> {
            assertThatThrownBy(() -> heavy.<Boolean, RuntimeException>of(ANN, () -> heavy.of(ANN, () -> true)))
                    .as("one of the user's two is taken").isInstanceOf(ResponseStatusException.class);
            written.set(true);
        }).iterator());

        assertThat(written).isTrue();
    }

    @Test
    void oneKnownToBeTooLargeIsRefusedBeforeItIsMade() {
        ask(BEN, 1);
        ask(ANN, 15);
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
        ask(ANN, 20);

        begin();
        assertThat(answers.ofChange(ANN, 100, () -> "x".repeat(8 * MB - 2)).getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(answers.underWay()).as("and counted as it is").isEqualTo(28L * MB);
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
