package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpSession;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.dto.TelegramSignIn;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.util.Base64;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Collectors;

/**
 * Sign-in with Telegram (see AccessControl.md). Telegram's login page sends the user back with their id, names and
 * photo, and a hash: an HMAC-SHA-256 of the other fields (sorted, as {@code key=value} lines) keyed with the SHA-256 of
 * the bot's token, which only Telegram and this server know. A sign-in older than {@link #MAX_AGE} is refused, so a
 * copied one cannot be used later. Telegram gives no email.
 * <p>
 * Telegram's result says who signed in, not which browser asked. So the browser first gets a one-time nonce from
 * {@link #start} (kept in its session here, and in the tab by the SPA), and the result counts only together with it
 * ({@link #requireStarted}). Without that, anyone could send a signed-in user a link to the return page with their own
 * Telegram result in it, and their Telegram account would become a way in to that user's account.
 */
@Component
public class TelegramLogin {

    /** How old a sign-in from Telegram may be. */
    static final Duration MAX_AGE = Duration.ofMinutes(5);
    /** How long after {@link #start} the sign-in may be completed: time to confirm on Telegram's page. */
    static final Duration START_MAX_AGE = Duration.ofMinutes(15);
    /** The session attribute holding the started sign-in: its nonce and the epoch second it was started. */
    static final String STARTED = TelegramLogin.class.getName() + ".started";

    private final String botToken;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();

    @Autowired
    public TelegramLogin(@Value("${rrpg.auth.telegram.bot-token:}") String botToken) {
        this(botToken, Clock.systemUTC());
    }

    TelegramLogin(String botToken, Clock clock) {
        this.botToken = botToken == null ? "" : botToken.trim();
        this.clock = clock;
    }

    /** Whether a bot is configured, so Telegram sign-in is offered. */
    public boolean enabled() {
        return botToken.contains(":");
    }

    /** The bot's id: the part of its token before the colon. Public (Telegram's login page is opened with it). */
    public @Nullable String botId() {
        return enabled() ? botToken.substring(0, botToken.indexOf(':')) : null;
    }

    /**
     * Starts a sign-in with Telegram on the browser of the session: the nonce it must complete it with. A new start
     * replaces an earlier one.
     */
    public String start(HttpSession session) {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String nonce = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        OneTimeValues.keep(session, STARTED, nonce, clock);
        return nonce;
    }

    /**
     * Uses up the sign-in started on the browser of the session (see {@link #start}); it can be completed only once.
     *
     * @throws IllegalArgumentException when no sign-in was started there, the nonce is not its own, or it is too old
     */
    public void requireStarted(HttpSession session, String nonce) {
        OneTimeValues.Kept started = OneTimeValues.take(session, STARTED).orElse(null);
        if (started == null || nonce == null || !MessageDigest.isEqual(
                started.value().getBytes(StandardCharsets.US_ASCII), nonce.getBytes(StandardCharsets.US_ASCII))) {
            throw new IllegalArgumentException("This sign-in with Telegram was not started here; start it again");
        }
        if (started.olderThan(START_MAX_AGE, clock)) {
            throw new IllegalArgumentException("The sign-in with Telegram took too long; start it again");
        }
    }

    /**
     * The sign-in from Telegram's fields, once their hash and age are checked. The fields signed are those given, each
     * as {@code key=value} in the order of their names, as Telegram signs them.
     *
     * @throws IllegalArgumentException when Telegram did not sign them, or they are too old
     */
    public @NonNull OAuth2AuthenticationToken verify(TelegramSignIn.Result fields) {
        if (!enabled()) {
            throw new IllegalArgumentException("Telegram sign-in is not set up");
        }
        if (fields == null || fields.hash() == null || fields.id() == null || fields.authDate() == null) {
            throw new IllegalArgumentException("Not a sign-in from Telegram");
        }
        Map<String, String> signed = new TreeMap<>();
        signed.put("id", fields.id().toString());
        signed.put("auth_date", fields.authDate().toString());
        putGiven(signed, "first_name", fields.firstName());
        putGiven(signed, "last_name", fields.lastName());
        putGiven(signed, "username", fields.username());
        putGiven(signed, "photo_url", fields.photoUrl());
        String data = signed.entrySet().stream()
                .map(entry -> entry.getKey() + "=" + entry.getValue())
                .collect(Collectors.joining("\n"));
        if (!MessageDigest.isEqual(sign(data).getBytes(StandardCharsets.US_ASCII),
                fields.hash().toLowerCase(Locale.ROOT).getBytes(StandardCharsets.US_ASCII))) {
            throw new IllegalArgumentException("Not a sign-in from Telegram");
        }
        long signedAt = fields.authDate();
        long now = clock.instant().getEpochSecond();
        if (signedAt < now - MAX_AGE.toSeconds() || signedAt > now + Duration.ofMinutes(1).toSeconds()) {
            throw new IllegalArgumentException("The sign-in from Telegram is too old; sign in again");
        }
        Map<String, Object> attributes = new LinkedHashMap<>(signed);
        attributes.remove("auth_date");
        DefaultOAuth2User user = new DefaultOAuth2User(List.of(), attributes, "id");
        return new OAuth2AuthenticationToken(user, user.getAuthorities(),
                SignInProvider.TELEGRAM.registrationId());
    }

    /** Puts the field among those signed when Telegram gave it. */
    private static void putGiven(Map<String, String> signed, String key, @Nullable String value) {
        if (value != null) {
            signed.put(key, value);
        }
    }

    /** The hex HMAC-SHA-256 of the data, keyed with the SHA-256 of the bot's token, as Telegram signs. */
    String sign(String data) {
        try {
            byte[] key = MessageDigest.getInstance("SHA-256").digest(botToken.getBytes(StandardCharsets.UTF_8));
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(data.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HMAC-SHA-256 is not available", e);
        }
    }

    /** A Telegram user's name: first and last name, else their @username. */
    public static @Nullable String displayName(Map<String, Object> attributes) {
        String name = (text(attributes, "first_name") + " " + text(attributes, "last_name")).trim();
        if (!name.isEmpty()) {
            return name;
        }
        String username = text(attributes, "username");
        return username.isEmpty() ? null : "@" + username;
    }

    private static @NonNull String text(Map<String, Object> attributes, String key) {
        Object value = attributes.get(key);
        return value == null ? "" : value.toString().trim();
    }
}
