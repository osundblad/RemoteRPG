package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import se.eris.rrpg.remoterpg.dto.TelegramSignIn;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

public class TelegramLoginTests {

    private static final String TOKEN = "123456:test-secret";
    private static final Instant NOW = Instant.parse("2026-11-18T10:00:00Z");
    private final TelegramLogin telegram = new TelegramLogin(TOKEN, Clock.fixed(NOW, ZoneOffset.UTC));

    /** The fields as Telegram signs them, written here independently of TelegramLogin. */
    public static Map<String, Object> signedByTelegram(String token, Instant at) throws Exception {
        return signedByTelegram(token, at, 4711L, "Åsa");
    }

    /** As {@link #signedByTelegram(String, Instant)}, for another Telegram account. */
    public static Map<String, Object> signedByTelegram(String token, Instant at, long id, String firstName)
            throws Exception {
        Map<String, Object> fields = new LinkedHashMap<>();
        fields.put("id", id);
        fields.put("first_name", firstName);
        fields.put("username", "asa_gm");
        fields.put("auth_date", at.getEpochSecond());
        String data = "auth_date=" + at.getEpochSecond() + "\nfirst_name=" + firstName + "\nid=" + id
                + "\nusername=asa_gm";
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(MessageDigest.getInstance("SHA-256")
                .digest(token.getBytes(StandardCharsets.UTF_8)), "HmacSHA256"));
        fields.put("hash", HexFormat.of().formatHex(mac.doFinal(data.getBytes(StandardCharsets.UTF_8))));
        return fields;
    }

    /**
     * The fields given, with the hash Telegram signs them with: of each "name=value", in the order of the names, one a
     * line.
     */
    public static Map<String, Object> signedByTelegram(String token, Map<String, Object> given) throws Exception {
        Map<String, Object> fields = new TreeMap<>(given);
        String data = fields.entrySet().stream().map(field -> field.getKey() + "=" + field.getValue())
                .collect(Collectors.joining("\n"));
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(MessageDigest.getInstance("SHA-256")
                .digest(token.getBytes(StandardCharsets.UTF_8)), "HmacSHA256"));
        fields.put("hash", HexFormat.of().formatHex(mac.doFinal(data.getBytes(StandardCharsets.UTF_8))));
        return fields;
    }

    /** The fields as the server reads them from the JSON Telegram's login page gave. */
    private static TelegramSignIn.Result result(Map<String, Object> fields) {
        return new TelegramSignIn.Result((Long) fields.get("id"), (String) fields.get("first_name"),
                (String) fields.get("last_name"), (String) fields.get("username"), (String) fields.get("photo_url"),
                (Long) fields.get("auth_date"), (String) fields.get("hash"));
    }

    @Test
    void acceptsWhatTelegramSigned() throws Exception {
        OAuth2AuthenticationToken token = telegram.verify(result(signedByTelegram(TOKEN, NOW.minusSeconds(30))));

        assertThat(token.getAuthorizedClientRegistrationId()).isEqualTo("telegram");
        assertThat(token.getPrincipal().getName()).isEqualTo("4711");
        assertThat(TelegramLogin.displayName(token.getPrincipal().getAttributes())).isEqualTo("Åsa");
    }

    @Test
    void refusesAChangedField() throws Exception {
        Map<String, Object> fields = signedByTelegram(TOKEN, NOW);
        fields.put("id", 1L); // someone else

        assertThatThrownBy(() -> telegram.verify(result(fields))).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void refusesWhatAnotherBotSigned() throws Exception {
        assertThatThrownBy(() -> telegram.verify(result(signedByTelegram("999:other", NOW))))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void refusesAnOldSignIn() throws Exception {
        assertThatThrownBy(() -> telegram.verify(result(signedByTelegram(TOKEN,
                NOW.minus(TelegramLogin.MAX_AGE).minus(Duration.ofSeconds(1))))))
                .hasMessageContaining("too old");
    }

    @Test
    void refusesASignInFromTheFuture() throws Exception {
        assertThatThrownBy(() -> telegram.verify(result(signedByTelegram(TOKEN, NOW.plus(Duration.ofMinutes(2))))))
                .hasMessageContaining("too old");
    }

    /** The other fields Telegram signs (a last name, a photo) count towards the hash as the others do. */
    @Test
    void acceptsEveryFieldTelegramSigns() {
        long at = NOW.getEpochSecond();
        String data = "auth_date=" + at + "\nfirst_name=Ann\nid=12\nlast_name=Berg\nphoto_url=https://t.me/a.jpg"
                + "\nusername=ann";
        TelegramSignIn.Result fields = new TelegramSignIn.Result(12L, "Ann", "Berg", "ann", "https://t.me/a.jpg", at,
                telegram.sign(data));

        OAuth2AuthenticationToken token = telegram.verify(fields);

        assertThat(token.getPrincipal().getAttributes()).containsEntry("last_name", "Berg")
                .containsEntry("photo_url", "https://t.me/a.jpg").doesNotContainKey("auth_date");
        assertThat(TelegramLogin.displayName(token.getPrincipal().getAttributes())).isEqualTo("Ann Berg");
    }

    @Test
    void refusesFieldsWithoutAHashIdOrTime() throws Exception {
        TelegramSignIn.Result fields = result(signedByTelegram(TOKEN, NOW));

        assertThatThrownBy(() -> telegram.verify(null)).hasMessageContaining("Not a sign-in");
        assertThatThrownBy(() -> telegram.verify(new TelegramSignIn.Result(fields.id(), fields.firstName(), null,
                fields.username(), null, fields.authDate(), null))).hasMessageContaining("Not a sign-in");
        assertThatThrownBy(() -> telegram.verify(new TelegramSignIn.Result(null, fields.firstName(), null,
                fields.username(), null, fields.authDate(), fields.hash()))).hasMessageContaining("Not a sign-in");
        assertThatThrownBy(() -> telegram.verify(new TelegramSignIn.Result(fields.id(), fields.firstName(), null,
                fields.username(), null, null, fields.hash()))).hasMessageContaining("Not a sign-in");
    }

    @Test
    void refusesEverythingWithoutABot() throws Exception {
        assertThatThrownBy(() -> new TelegramLogin("").verify(result(signedByTelegram(TOKEN, NOW))))
                .hasMessageContaining("not set up");
    }

    @Test
    void isOfferedOnlyWithABot() {
        assertThat(telegram.enabled()).isTrue();
        assertThat(telegram.botId()).isEqualTo("123456");
        assertThat(new TelegramLogin("").enabled()).isFalse();
        assertThat(new TelegramLogin("").botId()).isNull();
    }

    @Test
    void namesAUserByTheirNamesOrUsername() {
        assertThat(TelegramLogin.displayName(Map.of("first_name", "Ann", "last_name", "Berg"))).isEqualTo("Ann Berg");
        assertThat(TelegramLogin.displayName(Map.of("username", "ann"))).isEqualTo("@ann");
        assertThat(TelegramLogin.displayName(Map.of())).isNull();
    }

    /** Only a sign-in this browser started counts (see TelegramLogin#start). */
    @Nested
    class Started {

        private final MockHttpSession session = new MockHttpSession();

        @Test
        void completesWithTheNonceItWasStartedWith() {
            String nonce = telegram.start(session);

            telegram.requireStarted(session, nonce);
        }

        @Test
        void completesOnlyOnce() {
            String nonce = telegram.start(session);
            telegram.requireStarted(session, nonce);

            assertThatThrownBy(() -> telegram.requireStarted(session, nonce))
                    .hasMessageContaining("not started here");
        }

        @Test
        void refusesWhenNothingWasStarted() {
            assertThatThrownBy(() -> telegram.requireStarted(session, "guess"))
                    .hasMessageContaining("not started here");
            assertThatThrownBy(() -> telegram.requireStarted(null, "guess"))
                    .hasMessageContaining("not started here");
        }

        @Test
        void refusesAnotherNonce_andUsesUpTheStartedOne() {
            String nonce = telegram.start(session);
            String elsewhere = telegram.start(new MockHttpSession());

            assertThatThrownBy(() -> telegram.requireStarted(session, elsewhere))
                    .hasMessageContaining("not started here");
            assertThatThrownBy(() -> telegram.requireStarted(session, nonce))
                    .hasMessageContaining("not started here");
        }

        @Test
        void refusesAMissingNonce() {
            telegram.start(session);

            assertThatThrownBy(() -> telegram.requireStarted(session, null))
                    .hasMessageContaining("not started here");
        }

        @Test
        void aNewStartReplacesTheEarlierOne() {
            String first = telegram.start(session);
            String second = telegram.start(session);

            assertThat(second).isNotEqualTo(first);
            assertThatThrownBy(() -> telegram.requireStarted(session, first))
                    .hasMessageContaining("not started here");
        }

        @Test
        void refusesASignInStartedTooLongAgo() {
            String nonce = telegram.start(session);
            TelegramLogin later = new TelegramLogin(TOKEN, Clock.fixed(
                    NOW.plus(TelegramLogin.START_MAX_AGE).plusSeconds(1), ZoneOffset.UTC));

            assertThatThrownBy(() -> later.requireStarted(session, nonce)).hasMessageContaining("took too long");
        }

        @Test
        void acceptsASignInJustInTime() {
            String nonce = telegram.start(session);
            TelegramLogin later = new TelegramLogin(TOKEN, Clock.fixed(
                    NOW.plus(TelegramLogin.START_MAX_AGE), ZoneOffset.UTC));

            later.requireStarted(session, nonce);
        }
    }
}
