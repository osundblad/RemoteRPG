package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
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
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.StreamSupport;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.security.TelegramLoginTests.signedByTelegram;

/** What a campaign's owner, or who is to be it, does over HTTP from the browser they are signed in on. */
@SignInRequiredTest
class OwnerOfferHttpTests {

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
        HttpTestClient browser = new HttpTestClient(port);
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
