package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.http.server.ServletServerHttpResponse;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.ImportPlaces;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static se.eris.rrpg.remoterpg.QuickWaits.await;

/** Everybody imports one file at a time, and a few are imported at once in all; more wait, then are refused. */
class ImportPlaceTests {

    private static final String NEW_CAMPAIGN = "/api/admin/sessions/import";

    private final SessionService sessions = mock(SessionService.class);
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
    void findTheHandlers() throws NoSuchMethodException {
        importing = new HandlerMethod(new Handlers(), "imports");
        other = new HandlerMethod(new Handlers(), "other");
    }

    private ImportPlaceInterceptor interceptor(int atOnce, Duration wait) {
        return new ImportPlaceInterceptor(new ImportPlaces(atOnce, wait), owners, sessions);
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

    /** Or somebody could import as many at once as they have guests, or keep the owner from importing. */
    @Test
    void theGuestsOfOneOwnerCountAsOne_besideTheOwner() {
        UUID ann = UUID.randomUUID();
        MockHttpServletRequest first = into(UUID.randomUUID(), Role.GM);
        MockHttpServletRequest second = into(UUID.randomUUID(), Role.GM);
        when(sessions.ownerOf(any())).thenReturn(ann);
        begin(first);

        assertRefused(second);
        begin(by(ann));
    }

    @Test
    void theGuestsOfCampaignsWithoutAnOwnerCountAsOne() {
        begin(into(UUID.randomUUID(), Role.GM));

        assertRefused(into(UUID.randomUUID(), Role.GM));
    }

    /** Gives back each place as it comes, until nobody has one or waits. */
    private static void closeAll(ImportPlaces places, List<CompletableFuture<ImportPlaces.Held>> taken) {
        await().until(() -> {
            taken.stream().filter(CompletableFuture::isDone).forEach(done -> done.join().close());
            return places.asking() == 0;
        });
    }

    @Test
    void whoCountsTogetherWithOthersFillsOnlyTheirOwnShareOfThoseWaiting() {
        ImportPlaces places = new ImportPlaces(4, Duration.ofSeconds(20));
        List<CompletableFuture<ImportPlaces.Held>> taken = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            taken.add(CompletableFuture.supplyAsync(() -> places.take("guests", "one"),
                    task -> Thread.ofVirtual().start(task)));
        }
        await().until(() -> places.waiting() == 7);
        assertThatThrownBy(() -> places.take("guests", "one")).isInstanceOf(ResponseStatusException.class);

        taken.add(CompletableFuture.supplyAsync(() -> places.take("guests", "another"),
                task -> Thread.ofVirtual().start(task)));
        await().until(() -> places.waiting() == 8);
        closeAll(places, taken);
        assertThat(taken).allSatisfy(each -> assertThat(each).isCompleted());
    }

    /** A client that reads slowly keeps no place. */
    @Test
    void thePlaceIsGivenBackBeforeTheAnswerIsSent() {
        UUID ann = UUID.randomUUID();
        MockHttpServletRequest first = by(ann);
        begin(first);
        impatient.beforeBodyWrite("answer", importing.getReturnType(), MediaType.APPLICATION_JSON,
                JacksonJsonHttpMessageConverter.class, new ServletServerHttpRequest(first),
                new ServletServerHttpResponse(response));

        begin(by(ann));
        end(first); // given back already
        assertRefused(by(ann));
    }

    /** Each keeps the file it was sent. */
    @Test
    void noMoreOfAUsersWaitThanSoMany() {
        ImportPlaces places = new ImportPlaces(4, Duration.ofSeconds(20));
        List<CompletableFuture<ImportPlaces.Held>> waiting = new ArrayList<>();
        try (ImportPlaces.Held _ = places.take("ann", "ann")) {
            for (int i = 1; i < 8; i++) {
                waiting.add(CompletableFuture.supplyAsync(() -> places.take("ann", "ann"),
                        task -> Thread.ofVirtual().start(task)));
            }
            await().until(() -> places.waiting() == 7);
            assertThatThrownBy(() -> places.take("ann", "ann")).isInstanceOf(ResponseStatusException.class);
            places.take("bo", "bo").close();
        }
        closeAll(places, waiting);
    }

    /** Or a few of them could keep everybody's places while they wait for one busy campaign. */
    @Test
    void anImportGivesItsPlaceBackWhenTheCampaignStaysBusy() throws Exception {
        UUID campaign = UUID.randomUUID();
        CampaignOrder order = new CampaignOrder();
        UploadTurnInterceptor turn =
                new UploadTurnInterceptor(order, mock(UserAccess.class), Duration.ofMillis(50));
        MockHttpServletRequest map = into(campaign, Role.GM);
        map.setContentType("multipart/form-data; boundary=x");
        order.lock(campaign);
        try {
            CompletableFuture<Void> refused = CompletableFuture.runAsync(() -> assertThatThrownBy(() ->
                    turn.preHandle(map, response, importing)).isInstanceOfSatisfying(ResponseStatusException.class,
                    e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS)),
                    task -> Thread.ofVirtual().start(task));
            assertThat(refused).succeedsWithin(Duration.ofSeconds(10));
        } finally {
            order.unlock(campaign);
        }
        assertThat(turn.preHandle(map, response, importing)).isTrue();
        turn.afterCompletion(map, response, importing, null);
        assertThat(order.remembered()).isZero();
    }

    @Test
    void withoutTheSignInGateEachBrowserCountsForItself() {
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
        ImportPlaces places = new ImportPlaces(2, Duration.ofSeconds(20));
        ImportPlaces.Held first = places.take("ann", "ann");
        CompletableFuture<ImportPlaces.Held> second = CompletableFuture.supplyAsync(() -> places.take("ann", "ann"),
                task -> Thread.ofVirtual().start(task));
        await().until(() -> places.waiting() == 1);
        assertThat(second).isNotDone();

        first.close();
        assertThat(second).succeedsWithin(Duration.ofSeconds(10));
        assertThat(places.waiting()).isZero();
    }
}
