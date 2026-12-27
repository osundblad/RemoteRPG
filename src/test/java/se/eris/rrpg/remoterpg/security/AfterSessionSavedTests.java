package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** What a request leaves for after its session is saved is done once the filters within have ended, however they do. */
class AfterSessionSavedTests {

    private final MockHttpServletRequest request = new MockHttpServletRequest();
    private final List<String> done = new ArrayList<>();

    private void handled(Runnable within) throws Exception {
        new AfterSessionSaved().doFilter(request, new MockHttpServletResponse(), (_, _) -> {
            within.run();
            done.add("saved");
        });
    }

    @Test
    void whatIsLeftIsDoneAfterwards_oneThatFailsKeepsNoOtherFromIt() throws Exception {
        handled(() -> {
            AfterSessionSaved.run(request, () -> {
                throw new IllegalStateException("fails");
            });
            AfterSessionSaved.run(request, () -> done.add("closed"));
        });

        assertThat(done).containsExactly("saved", "closed");
    }

    @Test
    void whatIsLeftIsDoneAlsoWhenTheRequestFails() {
        assertThatThrownBy(() -> handled(() -> {
            AfterSessionSaved.run(request, () -> done.add("closed"));
            throw new IllegalStateException("The session could not be saved");
        })).hasMessage("The session could not be saved");

        assertThat(done).containsExactly("closed");
    }

    @Test
    void outsideTheFilterItIsDoneAtOnce() {
        AfterSessionSaved.run(request, () -> done.add("closed"));

        assertThat(done).containsExactly("closed");
    }

    /** What must not be done before the session is saved is not done at all where nobody says when that is. */
    @Test
    void whatIsOnlyForLaterIsDoneOnceSaved_andNeverOutsideTheFilter() throws Exception {
        assertThat(AfterSessionSaved.later(request, () -> done.add("never"))).isFalse();
        handled(() -> assertThat(AfterSessionSaved.later(request, () -> done.add("later"))).isTrue());

        assertThat(done).containsExactly("saved", "later");
    }
}
