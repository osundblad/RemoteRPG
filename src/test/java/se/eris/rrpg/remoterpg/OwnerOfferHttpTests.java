package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import se.eris.rrpg.remoterpg.store.PlayState;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.http.HttpResponse;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.StreamSupport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.security.TelegramLoginTests.signedByTelegram;

/** What a campaign's owner, or who is to be it, does over HTTP from the browser they are signed in on. */
@SignInRequiredTest
class OwnerOfferHttpTests {

    /** What an owner who is not approved now is told. */
    private static final String WAITS = "waits for an admin's approval";

    @LocalServerPort
    int port;
    @Autowired
    AppUserRepository users;
    @Autowired
    UserIdentityRepository identities;
    @Autowired
    CampaignMembers members;
    @Autowired
    ParticipantRepository participants;
    @Autowired
    PlayState playState;
    @Autowired
    CampaignOrder order;

    /** Signs in on a new browser as a new, approved user; {@code id} is theirs at Telegram. */
    private HttpTestClient signIn(long id, String name) throws Exception {
        return signIn(new HttpTestClient(port), id, name);
    }

    private HttpTestClient signIn(HttpTestClient browser, long id, String name) throws Exception {
        String nonce = HttpTestClient.json(browser.post("/api/auth/telegram/start", "{}")).get("nonce").asString();
        String body = new ObjectMapper().writeValueAsString(Map.of("nonce", nonce, "result",
                signedByTelegram("123456:test-secret", Instant.now(), id, name)));
        assertThat(browser.post("/api/auth/telegram", body).statusCode()).isEqualTo(200);
        AppUser user = users.findById(userOf(id)).orElseThrow();
        user.setStatus(UserStatus.APPROVED);
        users.save(user);
        return browser;
    }

    private UUID userOf(long id) {
        return identities.findByProviderAndSubject(SignInProvider.TELEGRAM, String.valueOf(id)).orElseThrow()
                .getUserId();
    }

    private static JsonNode row(HttpTestClient on) throws Exception {
        return HttpTestClient.json(on.get("/api/me/logins")).get(0);
    }

    @Test
    void theGmSeesTheOffer_saysNo_andTakesTheNextOne() throws Exception {
        long ownerId = UniqueIds.next();
        long annaId = UniqueIds.next();
        HttpTestClient owner = signIn(ownerId, "Olle");
        HttpTestClient anna = signIn(annaId, "Anna");
        JsonNode campaign = HttpTestClient.json(owner.post("/api/sessions", "{\"sessionName\":\"The River\"}"));
        UUID sessionId = UUID.fromString(campaign.get("sessionId").asString());
        ParticipantPrincipal ownersPlace = new ParticipantPrincipal(
                UUID.fromString(campaign.get("participantId").asString()), sessionId, Role.GM);
        JsonNode joined = HttpTestClient.json(anna.post("/api/sessions/join",
                "{\"joinCode\":\"" + campaign.get("joinCode").asString() + "\"}"));
        UUID annasPlace = UUID.fromString(joined.get("participantId").asString());
        members.setRole(ownersPlace, userOf(ownerId), sessionId, annasPlace, Role.GM);
        String offer = "/api/me/logins/" + annasPlace + "/campaign/offer";
        String board = "/api/sessions/" + sessionId + "/board";
        assertThat(anna.post(offer, "").statusCode()).as("offered to nobody").isEqualTo(409);

        members.offerOwnership(ownersPlace, userOf(ownerId), sessionId, annasPlace);

        assertThat(row(anna).get("offered").asBoolean()).isTrue();
        assertThat(row(owner).get("offered").asBoolean()).isFalse();
        assertThat(HttpTestClient.json(anna.get(board)).get("offer").get("participantId").asString())
                .isEqualTo(annasPlace.toString());
        assertThat(owner.post(offer, "").statusCode()).as("not the owner's place").isEqualTo(404);
        assertThat(anna.send("DELETE", offer, null).statusCode()).isEqualTo(200);
        assertThat(row(anna).get("offered").asBoolean()).isFalse();
        assertThat(row(anna).get("owner").asBoolean()).isFalse();

        members.offerOwnership(ownersPlace, userOf(ownerId), sessionId, annasPlace);
        assertThat(anna.post(offer, "").statusCode()).isEqualTo(200);

        assertThat(row(anna).get("owner").asBoolean()).isTrue();
        assertThat(row(anna).get("mayDelete").asBoolean()).isTrue();
        assertThat(row(owner).get("mayDelete").asBoolean()).isFalse();
    }

    /** The owner deletes their account: asked for what becomes of the campaign Anna is in, and told only to admins. */
    @Test
    void theCampaignIsLeftToTheGroup_onlyOnceThatIsChosen() throws Exception {
        long ownerId = UniqueIds.next();
        long annaId = UniqueIds.next();
        HttpTestClient owner = signIn(ownerId, "Olle");
        HttpTestClient anna = signIn(annaId, "Anna");
        JsonNode campaign = HttpTestClient.json(owner.post("/api/sessions", "{\"sessionName\":\"The River\"}"));
        anna.post("/api/sessions/join", "{\"joinCode\":\"" + campaign.get("joinCode").asString() + "\"}");
        String all = "/api/admin/sessions";

        assertThat(HttpTestClient.json(owner.get("/api/me/account")).get("sharedCampaigns").get(0).get("name")
                .asString()).isEqualTo("The River");
        assertThat(owner.send("DELETE", "/api/me/account", null).statusCode()).as("not asked").isEqualTo(409);
        assertThat(owner.send("DELETE", "/api/me/account?shared=KEEP", null).statusCode()).as("no such choice")
                .isEqualTo(400);
        assertThat(row(anna).get("ownerless").asBoolean()).isFalse();

        assertThat(owner.send("DELETE", "/api/me/account?shared=LEAVE", null).statusCode()).isEqualTo(200);

        assertThat(row(anna).get("ownerless").asBoolean()).isTrue();
        assertThat(anna.get(all + "/ownerless").statusCode()).as("for the admins only").isEqualTo(403);
        String export = all + "/" + campaign.get("sessionId").asString() + "/export";
        assertThat(anna.get(export).statusCode()).isEqualTo(403);

        AppUser user = users.findById(userOf(annaId)).orElseThrow();
        user.setAdmin(true);
        users.save(user);
        assertThat(HttpTestClient.json(anna.get(all + "/ownerless")).get("count").asInt()).isPositive();
        assertThat(anna.get(export).statusCode()).as("an admin looks at it first").isEqualTo(200);
        assertThat(anna.post(all + "/" + campaign.get("sessionId").asString() + "/enter", "").statusCode())
                .as("but does not switch to it").isEqualTo(403);
    }

    /**
     * A planned session is asked for in its campaign's turn alone: requests in two campaigns, each naming the other's
     * id for the session, are both answered.
     */
    @Test
    void plannedSessionsOfTwoCampaignsWaitForTheirOwnTurnOnly() throws Exception {
        HttpTestClient owner = signIn(UniqueIds.next(), "Olle");
        JsonNode river = HttpTestClient.json(owner.post("/api/sessions", "{\"sessionName\":\"The River\"}"));
        JsonNode cave = HttpTestClient.json(owner.post("/api/sessions", "{\"sessionName\":\"The Cave\"}"));
        UUID riverId = UUID.fromString(river.get("sessionId").asString());
        UUID caveId = UUID.fromString(cave.get("sessionId").asString());
        CompletableFuture<Integer> inRiver;
        CompletableFuture<Integer> inCave;
        order.lock(riverId);
        order.lock(caveId);
        try {
            inRiver = cancel(owner, river, caveId);
            inCave = cancel(owner, cave, riverId);
            Thread.sleep(500); // both wait for a turn by now
        } finally {
            order.unlock(caveId);
            order.unlock(riverId);
        }

        assertThat(inRiver.get(10, TimeUnit.SECONDS)).isEqualTo(404);
        assertThat(inCave.get(10, TimeUnit.SECONDS)).isEqualTo(404);
    }

    private static CompletableFuture<Integer> cancel(HttpTestClient on, JsonNode campaign, UUID planned) {
        return CompletableFuture.supplyAsync(() -> {
            try {
                return on.post("/api/me/logins/" + campaign.get("participantId").asString() + "/schedule/sessions/"
                        + planned + "/cancel", "").statusCode();
            } catch (Exception e) {
                throw new CompletionException(e);
            }
        });
    }

    /** An admin sets the owner back to pending: they do not switch to their campaign until they are approved again. */
    @Test
    void theOwnerSwitchesToTheirCampaignWhileApprovedOnly() throws Exception {
        long ownerId = UniqueIds.next();
        HttpTestClient owner = signIn(ownerId, "Olle");
        JsonNode campaign = HttpTestClient.json(owner.post("/api/sessions", "{\"sessionName\":\"The River\"}"));
        UUID place = UUID.fromString(campaign.get("participantId").asString());
        // The browser's login is to another campaign, and the owner is a player in the first
        JsonNode other = HttpTestClient.json(owner.post("/api/sessions", "{\"sessionName\":\"Other\"}"));
        owner.participant(other.get("participantId").asString());
        playState.inNewTransaction(() -> participants.findById(place).orElseThrow().setRole(Role.PLAYER));
        String path = "/api/admin/sessions/" + campaign.get("sessionId").asString();
        assertThat(listed(owner, other).get("canOpen").asBoolean()).isTrue();

        status(ownerId, UserStatus.PENDING);

        assertThat(listed(owner, other).get("canOpen").asBoolean()).isFalse();
        assertThat(listed(owner, other).get("canDownload").asBoolean()).isTrue();
        HttpResponse<String> refused = owner.post(path + "/enter", "");
        assertThat(refused.statusCode()).isEqualTo(403);
        assertThat(refused.body()).contains("waits for an admin's approval");
        assertThat(owner.get(path + "/export").statusCode()).as("the download stays theirs").isEqualTo(200);
        assertThat(roleAt(place)).isEqualTo(Role.PLAYER);

        status(ownerId, UserStatus.APPROVED);

        assertThat(owner.post(path + "/enter", "").statusCode()).isEqualTo(200);
        assertThat(roleAt(place)).isEqualTo(Role.GM);
    }

    /** An owner set back to pending runs their campaign, but does not delete or offer it, nor invite or make GMs. */
    @Test
    void theOwnerDeletesInvitesOffersAndMakesGmsWhileApprovedOnly() throws Exception {
        long ownerId = UniqueIds.next();
        long annaId = UniqueIds.next();
        long bobId = UniqueIds.next();
        HttpTestClient owner = signIn(ownerId, "Olle");
        HttpTestClient anna = signIn(annaId, "Anna");
        signIn(bobId, "Bob");
        String bobsEmail = "bob-" + bobId + "@example.com";
        email(bobId, bobsEmail);
        JsonNode campaign = HttpTestClient.json(owner.post("/api/sessions", "{\"sessionName\":\"The River\"}"));
        UUID sessionId = UUID.fromString(campaign.get("sessionId").asString());
        UUID place = UUID.fromString(campaign.get("participantId").asString());
        ParticipantPrincipal ownersPlace = new ParticipantPrincipal(place, sessionId, Role.GM);
        UUID annasPlace = UUID.fromString(HttpTestClient.json(anna.post("/api/sessions/join",
                "{\"joinCode\":\"" + campaign.get("joinCode").asString() + "\"}")).get("participantId").asString());
        members.setRole(ownersPlace, userOf(ownerId), sessionId, annasPlace, Role.GM);
        UUID carlsPlace = UUID.fromString(HttpTestClient.json(signIn(UniqueIds.next(), "Carl").post(
                "/api/sessions/join", "{\"joinCode\":\"" + campaign.get("joinCode").asString() + "\"}"))
                .get("participantId").asString());
        String own = "/api/me/logins/" + place + "/campaign";
        String session = "/api/sessions/" + sessionId;
        String addBob = "{\"email\":\"" + bobsEmail + "\"}";
        members.offerOwnership(ownersPlace, userOf(ownerId), sessionId, annasPlace);
        // Anna runs the campaign too, and was never approved
        status(annaId, UserStatus.PENDING);

        status(ownerId, UserStatus.PENDING);

        waits(owner.get(own + "/deletion"));
        waits(owner.send("DELETE", own, null));
        waits(owner.get("/api/admin/sessions/" + sessionId + "/deletion"));
        waits(owner.send("DELETE", "/api/admin/sessions/" + sessionId, null));
        waits(owner.post(session + "/members", addBob));
        waits(owner.post(session + "/members", "{\"email\":\"nobody-" + bobId + "@example.com\"}"));
        waits(owner.post(session + "/join-code", ""));
        assertThatThrownBy(() -> members.offerOwnership(ownersPlace, userOf(ownerId), sessionId, annasPlace))
                .hasMessageContaining(WAITS);
        members.withdrawOffer(ownersPlace, userOf(ownerId), sessionId);
        assertThatThrownBy(() -> members.setRole(ownersPlace, userOf(ownerId), sessionId, carlsPlace, Role.GM))
                .hasMessageContaining(WAITS);
        assertThat(roleAt(carlsPlace)).isEqualTo(Role.PLAYER);
        assertThatThrownBy(() -> members.offerOwnership(ownersPlace, userOf(ownerId), sessionId, annasPlace))
                .hasMessageContaining(WAITS);
        assertThat(owner.get(own + "/export").statusCode()).as("the download stays theirs").isEqualTo(200);
        assertThat(owner.send("PUT", own + "/name", "{\"name\":\"The Lake\"}").statusCode()).isEqualTo(200);
        assertThat(anna.post(session + "/members", addBob).statusCode()).as("another GM").isEqualTo(200);
        assertThat(anna.post(session + "/join-code", "").statusCode()).as("another GM").isEqualTo(200);

        status(ownerId, UserStatus.APPROVED);
        assertThat(owner.post(session + "/join-code", "").statusCode()).isEqualTo(200);
        members.setRole(ownersPlace, userOf(ownerId), sessionId, carlsPlace, Role.GM);
        assertThat(roleAt(carlsPlace)).isEqualTo(Role.GM);
        status(ownerId, UserStatus.PENDING);
        members.setRole(ownersPlace, userOf(ownerId), sessionId, carlsPlace, Role.PLAYER);
        assertThat(roleAt(carlsPlace)).as("taking the role away needs no approval").isEqualTo(Role.PLAYER);
        status(ownerId, UserStatus.APPROVED);
        members.offerOwnership(ownersPlace, userOf(ownerId), sessionId, annasPlace);
        assertThat(owner.get(own + "/deletion").statusCode()).isEqualTo(200);
        assertThat(owner.send("DELETE", own, null).statusCode()).isEqualTo(200);

        status(ownerId, UserStatus.PENDING);
        waits(owner.send("DELETE", own + "/for-good", null));
        assertThat(owner.get(own + "/trash-export").statusCode()).as("the download stays theirs").isEqualTo(200);
        assertThat(owner.post(own + "/restore", "").statusCode()).as("nothing is lost by it").isEqualTo(200);
        assertThat(roleAt(place)).isEqualTo(Role.GM);
    }

    /** Vera signs in on the owner's browser, which still holds their campaign login: she is not told how it is. */
    @Test
    void somebodyElseOnTheOwnersBrowserIsAnsweredTheSameWhetherTheOwnerWaits() throws Exception {
        long ownerId = UniqueIds.next();
        HttpTestClient browser = signIn(ownerId, "Olle");
        JsonNode campaign = HttpTestClient.json(browser.post("/api/sessions", "{\"sessionName\":\"The River\"}"));
        String session = "/api/sessions/" + campaign.get("sessionId").asString();
        signIn(browser, UniqueIds.next(), "Vera");
        browser.participant(campaign.get("participantId").asString());

        for (UserStatus owners : List.of(UserStatus.APPROVED, UserStatus.PENDING)) {
            status(ownerId, owners);
            for (HttpResponse<String> answer : List.of(browser.post(session + "/join-code", ""),
                    browser.post(session + "/members", "{\"email\":\"x@example.com\"}"))) {
                assertThat(answer.statusCode()).as("the owner is " + owners).isEqualTo(403);
                assertThat(answer.body()).doesNotContain(WAITS).contains("signed in as themselves");
            }
        }
    }

    /** A superadmin's email of any of their ways to sign in makes them one, not only the one their account shows. */
    @Test
    void anOwnerWhoIsASuperadminByAnotherWayDoesNotWait() throws Exception {
        long ownerId = UniqueIds.next();
        HttpTestClient owner = signIn(ownerId, "Olle");
        JsonNode campaign = HttpTestClient.json(owner.post("/api/sessions", "{\"sessionName\":\"The River\"}"));
        String code = "/api/sessions/" + campaign.get("sessionId").asString() + "/join-code";
        status(ownerId, UserStatus.PENDING);
        waits(owner.post(code, ""));
        UserIdentity other = new UserIdentity(userOf(ownerId), SignInProvider.GOOGLE, "google-" + ownerId);
        other.setEmail("superadmin@example.com");
        other.setEmailVerified(true);
        identities.save(other);
        try {
            assertThat(owner.post(code, "").statusCode()).isEqualTo(200);
        } finally {
            identities.delete(other);
        }
    }

    /** Leaving the server needs nobody's approval: the campaign goes with the account, or stays with the group. */
    @ParameterizedTest
    @ValueSource(strings = {"DELETE", "LEAVE"})
    void anOwnerWhoWaitsDeletesTheirAccount(String shared) throws Exception {
        long ownerId = UniqueIds.next();
        HttpTestClient owner = signIn(ownerId, "Olle");
        HttpTestClient anna = signIn(UniqueIds.next(), "Anna");
        JsonNode campaign = HttpTestClient.json(owner.post("/api/sessions", "{\"sessionName\":\"The River\"}"));
        anna.post("/api/sessions/join", "{\"joinCode\":\"" + campaign.get("joinCode").asString() + "\"}");
        status(ownerId, UserStatus.PENDING);

        assertThat(owner.send("DELETE", "/api/me/account?shared=" + shared, null).statusCode()).isEqualTo(200);

        assertThat(identities.findByProviderAndSubject(SignInProvider.TELEGRAM, String.valueOf(ownerId))).isEmpty();
        assertThat(HttpTestClient.json(anna.get("/api/me/logins")).size()).isEqualTo(shared.equals("LEAVE") ? 1 : 0);
    }

    /** A guest who is a GM, as in a campaign from before accounts: whoever holds their key could invite people. */
    @Test
    void theOwnerGetsTheRejoinKeyOfAGuestGameMasterWhileApprovedOnly() throws Exception {
        long ownerId = UniqueIds.next();
        HttpTestClient owner = signIn(ownerId, "Olle");
        JsonNode campaign = HttpTestClient.json(owner.post("/api/sessions", "{\"sessionName\":\"The River\"}"));
        String joinAs = "{\"joinCode\":\"" + campaign.get("joinCode").asString() + "\",\"displayName\":\"%s\"}";
        String places = "/api/sessions/" + campaign.get("sessionId").asString() + "/participants/";
        HttpTestClient guests = new HttpTestClient(port);
        String player = HttpTestClient.json(guests.post("/api/sessions/join", joinAs.formatted("Pia")))
                .get("participantId").asString();
        String gm = HttpTestClient.json(guests.post("/api/sessions/join", joinAs.formatted("Gus")))
                .get("participantId").asString();
        playState.inNewTransaction(() -> {
            Participant guest = participants.findById(UUID.fromString(gm)).orElseThrow();
            guest.setRole(Role.GM);
            participants.save(guest);
        });

        status(ownerId, UserStatus.PENDING);
        waits(owner.post(places + gm + "/rejoin-key", ""));
        assertThat(owner.post(places + player + "/rejoin-key", "").statusCode()).as("a player's").isEqualTo(200);

        status(ownerId, UserStatus.APPROVED);
        assertThat(owner.post(places + gm + "/rejoin-key", "").statusCode()).isEqualTo(200);
    }

    /** A superadmin who switched to the campaign is not held to its owner's approval. */
    @Test
    void aSuperadminOnAVisitInvitesPeopleWhileTheOwnerWaits() throws Exception {
        long ownerId = UniqueIds.next();
        long adminId = UniqueIds.next();
        HttpTestClient owner = signIn(ownerId, "Olle");
        HttpTestClient admin = signIn(adminId, "Sam");
        JsonNode campaign = HttpTestClient.json(owner.post("/api/sessions", "{\"sessionName\":\"The River\"}"));
        String id = campaign.get("sessionId").asString();
        email(adminId, "superadmin@example.com");
        try {
            status(ownerId, UserStatus.PENDING);
            assertThat(admin.post("/api/admin/sessions/" + id + "/enter", "").statusCode()).isEqualTo(200);
            admin.participant(campaign.get("participantId").asString());

            HttpResponse<String> made = admin.post("/api/sessions/" + id + "/join-code", "");
            assertThat(made.statusCode()).isEqualTo(200);
            String code = HttpTestClient.json(made).get("joinCode").asString();
            assertThat(owner.post("/api/sessions/" + id + "/join-code", "").statusCode()).isEqualTo(403);
            UUID carlsPlace = UUID.fromString(HttpTestClient.json(signIn(UniqueIds.next(), "Carl").post(
                    "/api/sessions/join", "{\"joinCode\":\"" + code + "\"}")).get("participantId").asString());
            ParticipantPrincipal visit = new ParticipantPrincipal(
                    UUID.fromString(campaign.get("participantId").asString()), UUID.fromString(id),
                    Role.GM, false, true);
            members.setRole(visit, userOf(adminId), UUID.fromString(id), carlsPlace, Role.GM);
            assertThat(roleAt(carlsPlace)).isEqualTo(Role.GM);
        } finally {
            email(adminId, null);
        }
    }

    private void email(long id, String email) {
        AppUser user = users.findById(userOf(id)).orElseThrow();
        user.setEmail(email);
        users.save(user);
    }

    private static void waits(HttpResponse<String> answer) {
        assertThat(answer.statusCode()).isEqualTo(403);
        assertThat(answer.body()).contains(WAITS);
    }

    private void status(long id, UserStatus status) {
        AppUser user = users.findById(userOf(id)).orElseThrow();
        user.setStatus(status);
        users.save(user);
    }

    private Role roleAt(UUID place) {
        AtomicReference<Role> role = new AtomicReference<>();
        playState.inNewTransaction(() -> role.set(participants.findById(place).orElseThrow().getRole()));
        return role.get();
    }

    private static JsonNode listed(HttpTestClient on, JsonNode campaign) throws Exception {
        return StreamSupport.stream(HttpTestClient.json(on.get("/api/admin/sessions")).spliterator(), false)
                .filter(row -> row.get("id").asString().equals(campaign.get("sessionId").asString()))
                .findFirst().orElseThrow();
    }
}
