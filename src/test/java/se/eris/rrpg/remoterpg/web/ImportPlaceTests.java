package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ImportPlaces;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static se.eris.rrpg.remoterpg.QuickWaits.await;

/** Everybody imports one file at a time, and a few are imported at once in all; more wait, then are refused. */
class ImportPlaceTests {

    private static final String NEW_CAMPAIGN = "/api/admin/sessions/import";

    private final RrpgAuthProperties auth = mock(RrpgAuthProperties.class);
    private final PlayState state = mock(PlayState.class);
    private final GeneratorOwner owners = mock(GeneratorOwner.class);
    private final ImportPlaceInterceptor impatient = interceptor(2, Duration.ofMillis(50));
    private final MockHttpServletResponse response = new MockHttpServletResponse();
    private HandlerMethod importing;
    private HandlerMethod other;

    /** Handlers of the test's own, one that imports a file and one that does not. */
    static class Handlers {
        @FileImport
        public void imports() {
        }

        public void other() {
        }
    }

    @BeforeEach
    void withTheSignInGate() throws NoSuchMethodException {
        importing = new HandlerMethod(new Handlers(), "imports");
        other = new HandlerMethod(new Handlers(), "other");
        when(auth.requireSignIn()).thenReturn(true);
        when(state.ownerIfInMemory(any(), any())).thenAnswer(asked -> asked.getArgument(1));
    }

    private ImportPlaceInterceptor interceptor(int atOnce, Duration wait) {
        return new ImportPlaceInterceptor(new ImportPlaces(atOnce, wait, auth, state), owners);
    }

    /** An import of a new campaign, from a browser signed in by the user. */
    private MockHttpServletRequest by(UUID user) {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", NEW_CAMPAIGN);
        when(owners.of(request)).thenReturn(GeneratorOwner.ofUser(user));
        return request;
    }

    /** An import of a map into the campaign, by one of its members without an account. */
    private MockHttpServletRequest into(UUID campaign, Role role) {
        MockHttpServletRequest request =
                new MockHttpServletRequest("POST", "/api/sessions/" + campaign + "/maps/import");
        request.setUserPrincipal(new ParticipantPrincipal(UUID.randomUUID(), campaign, role));
        return request;
    }

    private void begin(MockHttpServletRequest request) {
        assertThat(impatient.preHandle(request, response, importing)).isTrue();
    }

    private void end(MockHttpServletRequest request) {
        impatient.afterCompletion(request, response, importing, null);
    }

    private void assertRefused(MockHttpServletRequest request) {
        assertThatThrownBy(() -> impatient.preHandle(request, response, importing))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
    }

    @Test
    void aUserImportsOneFileAtATime_whateverTheBrowser() {
        UUID ann = UUID.randomUUID();
        MockHttpServletRequest first = by(ann);
        begin(first);

        assertRefused(by(ann));
        begin(by(UUID.randomUUID()));
        end(first);
        begin(by(ann));
    }

    /** A map of a campaign and a new campaign are the same user's imports. */
    @Test
    void aMapCountsAsACampaignDoes() {
        UUID ann = UUID.randomUUID();
        MockHttpServletRequest map = into(UUID.randomUUID(), Role.GM);
        when(owners.of(map)).thenReturn(GeneratorOwner.ofUser(ann));
        begin(map);

        assertRefused(by(ann));
    }

    @Test
    void soManyAreImportedAtOnceInAll() {
        MockHttpServletRequest first = by(UUID.randomUUID());
        begin(first);
        begin(by(UUID.randomUUID()));

        assertRefused(by(UUID.randomUUID()));
        end(first);
        end(first); // given back once only
        begin(by(UUID.randomUUID()));
        assertRefused(by(UUID.randomUUID()));
    }

    /** An owner or an admin imports pictures into a campaign they are not logged in to. */
    @Test
    void anApprovedUserCountsForThemselvesInACampaignTheyAreNotLoggedInTo() {
        UUID ann = UUID.randomUUID();
        MockHttpServletRequest pictures =
                new MockHttpServletRequest("POST", "/api/admin/sessions/" + UUID.randomUUID() + "/images/import");
        when(owners.of(pictures)).thenReturn(GeneratorOwner.ofUser(ann));
        begin(pictures);

        assertRefused(by(ann));
    }

    /** Or somebody could import as many at once as they have guests. */
    @Test
    void aGameMasterWithoutAnAccountCountsForTheCampaignsOwner() {
        UUID ann = UUID.randomUUID();
        UUID campaign = UUID.randomUUID();
        when(state.ownerIfInMemory(eq(campaign), any())).thenReturn(ann);
        begin(by(ann));

        assertRefused(into(campaign, Role.GM));
        begin(into(UUID.randomUUID(), Role.GM));
    }

    @Test
    void withoutTheSignInGateEachBrowserCountsForItself() {
        when(auth.requireSignIn()).thenReturn(false);
        MockHttpSession browser = new MockHttpSession();
        MockHttpServletRequest first = new MockHttpServletRequest("POST", NEW_CAMPAIGN);
        MockHttpServletRequest again = new MockHttpServletRequest("POST", NEW_CAMPAIGN);
        MockHttpServletRequest noSession = new MockHttpServletRequest("POST", NEW_CAMPAIGN);
        first.setSession(browser);
        again.setSession(browser);
        for (MockHttpServletRequest request : new MockHttpServletRequest[]{first, again, noSession}) {
            when(owners.of(request)).thenReturn(GeneratorOwner.LOCAL);
        }
        begin(first);

        assertRefused(again);
        begin(noSession);
    }

    /** The handler refuses them, at once. */
    @Test
    void whoMayNotImportTakesNoPlaceAndDoesNotWait() {
        UUID campaign = UUID.randomUUID();
        begin(by(UUID.randomUUID()));
        begin(by(UUID.randomUUID()));

        begin(into(campaign, Role.PLAYER));
        MockHttpServletRequest elsewhere = into(campaign, Role.GM);
        elsewhere.setUserPrincipal(new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM));
        begin(elsewhere);
        begin(new MockHttpServletRequest("POST", NEW_CAMPAIGN));
    }

    @Test
    void whatImportsNoFileTakesNoPlace() {
        UUID ann = UUID.randomUUID();
        begin(by(ann));

        assertThat(impatient.preHandle(by(ann), response, other)).isTrue();
        assertThat(impatient.preHandle(by(ann), response, new Object())).isTrue();
    }

    @Test
    void oneThatWaitedGetsThePlaceGivenBack() {
        ImportPlaces places = new ImportPlaces(2, Duration.ofSeconds(20), auth, state);
        ImportPlaces.Held first = places.take("ann");
        CompletableFuture<ImportPlaces.Held> second = CompletableFuture.supplyAsync(() -> places.take("ann"),
                task -> Thread.ofVirtual().start(task));
        await().until(() -> places.waiting() == 1);
        assertThat(second).isNotDone();

        first.close();
        assertThat(second).succeedsWithin(Duration.ofSeconds(10));
        assertThat(places.waiting()).isZero();
    }
}
