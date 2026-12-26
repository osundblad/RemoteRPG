package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.security.TelegramLoginTests.signedByTelegram;

/** A campaign offered to another GM, answered over HTTP from the browser they are signed in on. */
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
}
