package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.store.PlayState;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.http.HttpResponse;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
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

    /** An owner set back to pending runs their campaign, but does not delete it, invite anybody new, or offer it. */
    @Test
    void theOwnerDeletesInvitesAndOffersWhileApprovedOnly() throws Exception {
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
        assertThatThrownBy(() -> members.offerOwnership(ownersPlace, userOf(ownerId), sessionId, annasPlace))
                .hasMessageContaining(WAITS);
        assertThat(owner.get(own + "/export").statusCode()).as("the download stays theirs").isEqualTo(200);
        assertThat(owner.send("PUT", own + "/name", "{\"name\":\"The Lake\"}").statusCode()).isEqualTo(200);
        assertThat(anna.post(session + "/members", addBob).statusCode()).as("another GM").isEqualTo(200);
        assertThat(anna.post(session + "/join-code", "").statusCode()).as("another GM").isEqualTo(200);

        status(ownerId, UserStatus.APPROVED);
        assertThat(owner.post(session + "/join-code", "").statusCode()).isEqualTo(200);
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
    void somebodyElseOnTheOwnersBrowserIsNotToldThatTheOwnerWaits() throws Exception {
        long ownerId = UniqueIds.next();
        HttpTestClient browser = signIn(ownerId, "Olle");
        JsonNode campaign = HttpTestClient.json(browser.post("/api/sessions", "{\"sessionName\":\"The River\"}"));
        String session = "/api/sessions/" + campaign.get("sessionId").asString();
        signIn(browser, UniqueIds.next(), "Vera");
        browser.participant(campaign.get("participantId").asString());
        status(ownerId, UserStatus.PENDING);

        for (HttpResponse<String> answer : List.of(browser.post(session + "/join-code", ""),
                browser.post(session + "/members", "{\"email\":\"x@example.com\"}"))) {
            assertThat(answer.statusCode()).isEqualTo(403);
            assertThat(answer.body()).doesNotContain(WAITS).contains("signed in as themselves");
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

            assertThat(admin.post("/api/sessions/" + id + "/join-code", "").statusCode()).isEqualTo(200);
            assertThat(owner.post("/api/sessions/" + id + "/join-code", "").statusCode()).isEqualTo(403);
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
