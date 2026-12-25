package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.FactorGrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserRequest;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserRequest;
import org.springframework.security.oauth2.core.AuthorizationGrantType;
import org.springframework.security.oauth2.core.OAuth2AccessToken;
import org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.OidcUserInfo;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.oauth2.core.oidc.user.OidcUserAuthority;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.security.oauth2.core.user.OAuth2UserAuthority;
import org.springframework.util.LinkedMultiValueMap;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.SignInProvider;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.ObjectOutputStream;
import java.math.BigInteger;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** What a session attribute is kept as in the database, and what it may be read back as. */
@ExtendWith(OutputCaptureExtension.class)
class SessionAttributeJsonTests {

    private static final Instant NOW = Instant.parse("2026-12-23T10:00:00.123456Z");

    private static Object roundTrip(Object attribute) {
        return SessionAttributeJson.read(SessionAttributeJson.write(attribute));
    }

    private static Object read(String json) {
        return SessionAttributeJson.read(json.getBytes(StandardCharsets.UTF_8));
    }

    private static String written(Object attribute) {
        return new String(SessionAttributeJson.write(attribute), StandardCharsets.UTF_8);
    }

    private static ClientRegistration registration(String id, String nameAttribute) {
        return ClientRegistration.withRegistrationId(id).clientId("client")
                .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
                .redirectUri("{baseUrl}/login/oauth2/code/{registrationId}")
                .authorizationUri("https://example.com/authorize").tokenUri("https://example.com/token")
                .userNameAttributeName(nameAttribute).build();
    }

    private static OAuth2AccessToken accessToken() {
        return new OAuth2AccessToken(OAuth2AccessToken.TokenType.BEARER, "access", NOW, NOW.plusSeconds(60));
    }

    /** The authority Spring adds to every sign-in with an authorization code, with when it was used. */
    private static GrantedAuthority factor() {
        return FactorGrantedAuthority.withAuthority(FactorGrantedAuthority.AUTHORIZATION_CODE_AUTHORITY)
                .issuedAt(NOW).build();
    }

    /** A sign-in with the user, its authorities and the factor's, as Spring makes it. */
    private static SecurityContextImpl signIn(OAuth2User user, String registrationId) {
        List<GrantedAuthority> authorities = new ArrayList<>(user.getAuthorities());
        authorities.add(factor());
        return new SecurityContextImpl(new OAuth2AuthenticationToken(user, authorities, registrationId));
    }

    /** Google's user as Spring loads it (its issuer a URL, its times moments), as the app keeps it. */
    private static OidcUser google() throws Exception {
        OidcIdToken token = new OidcIdToken("eyJhbGciOi.signed.token", NOW, NOW.plusSeconds(3600),
                Map.of("iss", URI.create("https://accounts.google.com").toURL(), "sub", "1234",
                        "aud", List.of("client"), "email", "ann@example.com", "email_verified", true,
                        "iat", NOW, "exp", NOW.plusSeconds(3600)));
        OidcUserInfo info = new OidcUserInfo(Map.of("sub", "1234", "name", "Ann", "picture", "https://x/a.png"));
        DefaultOidcUser loaded = new DefaultOidcUser(List.of(new OidcUserAuthority(token, info, "sub"),
                new SimpleGrantedAuthority("SCOPE_openid"), new SimpleGrantedAuthority("SCOPE_email"),
                new SimpleGrantedAuthority("SCOPE_profile")), token, info, "sub");
        return SignIns.asKept(loaded, new OidcUserRequest(registration("google", "sub"), accessToken(), token));
    }

    @Test
    void aGoogleSignIn_readsAsItWasWritten_withoutTheSignedToken() throws Exception {
        SecurityContextImpl context = signIn(google(), "google");

        Object read = roundTrip(context);

        assertThat(read).isEqualTo(context);
        OidcUser user = (OidcUser) ((OAuth2AuthenticationToken) ((SecurityContextImpl) read).getAuthentication())
                .getPrincipal();
        assertThat(user.getName()).isEqualTo("1234");
        assertThat(user.getIssuer()).hasToString("https://accounts.google.com");
        assertThat(user.getEmail()).isEqualTo("ann@example.com");
        assertThat(user.getIdToken().getTokenValue()).isEqualTo(SessionAttributeJson.ID_TOKEN_NOT_KEPT);
        assertThat(written(context)).doesNotContain("eyJhbGciOi");
    }

    @Test
    void aDiscordSignIn_withNestedAndMissingValues_readsAsItWasWritten() {
        Map<String, Object> attributes = new LinkedHashMap<>();
        attributes.put("id", "80351110224678912");
        attributes.put("username", "Ann");
        attributes.put("banner", null);
        attributes.put("flags", 64L);
        attributes.put("accent_color", 3_000_000_000L);
        attributes.put("avatar_decoration_data", Map.of("sku_id", "1", "expires_at", 2L));
        attributes.put("collectibles", Map.of("nameplate",
                Map.of("sku_id", "2", "asset", "nameplates/a/", "label", "A", "palette", "crimson")));
        attributes.put("primary_guild", Map.of("identity_guild_id", "3", "tag", "ABC", "identity_enabled", true));
        attributes.put("roles", List.of("a", "b"));
        attributes.put("ratio", 0.5f);
        OAuth2User loaded = new DefaultOAuth2User(List.of(new OAuth2UserAuthority(attributes, "id"),
                new SimpleGrantedAuthority("SCOPE_identify"), new SimpleGrantedAuthority("SCOPE_email")),
                attributes, "id");
        OAuth2User user = SignIns.asKept(loaded,
                new OAuth2UserRequest(registration("discord", "id"), accessToken()));
        SecurityContextImpl context = signIn(user, "discord");

        assertThat(roundTrip(context)).isEqualTo(context);
        assertThat(user.getName()).isEqualTo("80351110224678912");
        assertThat(user.<Object>getAttribute("flags")).isEqualTo(64);
    }

    @Test
    void aTelegramSignIn_readsAsItWasWritten() {
        DefaultOAuth2User user = new DefaultOAuth2User(List.of(),
                new LinkedHashMap<>(Map.of("id", "42", "first_name", "Ann", "username", "ann")), "id");
        SecurityContextImpl context = new SecurityContextImpl(new OAuth2AuthenticationToken(user, List.of(),
                "telegram"));

        assertThat(roundTrip(context)).isEqualTo(context);
    }

    @Test
    void aSignInUnderWay_readsAsItWasWritten() {
        OAuth2AuthorizationRequest request = OAuth2AuthorizationRequest.authorizationCode()
                .authorizationUri("https://accounts.google.com/o/oauth2/v2/auth").clientId("client")
                .redirectUri("https://eris.se/login/oauth2/code/google").scopes(Set.of("openid", "email"))
                .state("state").additionalParameters(Map.of("nonce", "hashed", "code_challenge", "challenge",
                        "code_challenge_method", "S256"))
                .attributes(Map.of("registration_id", "google", "nonce", "nonce", "code_verifier", "verifier"))
                .build();

        assertThat(roundTrip(request)).usingRecursiveComparison().isEqualTo(request);
    }

    @Test
    void theAppsOwnValues_readAsTheyWereWritten() {
        UserAccess.SignInKept signInKept = new UserAccess.SignInKept(SignInProvider.DISCORD, "d-1", 2);
        SessionLogin.Kept login = new SessionLogin.Kept(new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(),
                Role.GM, false, true), 1234L, 1, UUID.randomUUID(), Boolean.TRUE, UUID.randomUUID());
        SessionLogin.Kept guestsLogin = new SessionLogin.Kept(new ParticipantPrincipal(UUID.randomUUID(),
                UUID.randomUUID(), Role.PLAYER), 5L, 0, null, null);

        assertThat(roundTrip(signInKept)).isEqualTo(signInKept);
        assertThat(roundTrip(login)).isEqualTo(login);
        assertThat(roundTrip(guestsLogin)).isEqualTo(guestsLogin);
        assertThat(roundTrip("a one-time value 1766484000")).isEqualTo("a one-time value 1766484000");
    }

    @Test
    void writingAnythingElse_fails() throws Exception {
        Map<String, Object> withUrl = new LinkedHashMap<>(Map.of("id", "1",
                "page", URI.create("https://example.com").toURL()));
        DefaultOAuth2User notKept = new DefaultOAuth2User(List.of(), withUrl, "id");

        assertThatThrownBy(() -> SessionAttributeJson.write(new LinkedMultiValueMap<String, String>()))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("no attribute of this kind");
        assertThatThrownBy(() -> SessionAttributeJson.write(42)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> SessionAttributeJson.write(new SecurityContextImpl(
                UsernamePasswordAuthenticationToken.authenticated("someone", null, List.of()))))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("only Google's");
        assertThatThrownBy(() -> SessionAttributeJson.write(signIn(notKept, "discord")))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("plain values");
    }

    /** An object that says so when Java serialization reads it. */
    static final class Telling implements java.io.Serializable {
        static boolean made;

        @java.io.Serial
        private void readObject(java.io.ObjectInputStream in) throws IOException, ClassNotFoundException {
            in.defaultReadObject();
            made = true;
        }
    }

    @Test
    void javaSerialization_isNeverRead(CapturedOutput output) throws Exception {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ObjectOutputStream out = new ObjectOutputStream(bytes)) {
            out.writeObject(new ArrayList<>(List.of(new Telling())));
        }

        assertThat(SessionAttributeJson.read(bytes.toByteArray())).isNull();
        assertThat(Telling.made).isFalse();
        assertThat(output).contains("A session attribute was refused, so it reads as none: it is not JSON");
    }

    /** A campaign login as written, with {@code from} replaced by {@code to}. */
    private static String loginWith(String from, String to) {
        String json = written(new SessionLogin.Kept(new ParticipantPrincipal(
                UUID.fromString("00000000-0000-0000-0000-000000000001"),
                UUID.fromString("00000000-0000-0000-0000-000000000002"), Role.GM), 1L, 0, null));
        assertThat(json).contains(from);
        return json.replace(from, to);
    }

    /** One kept before a login said which way to sign in it was made with: it says nothing of it. */
    @Test
    void aLoginKeptWithoutItsWayToSignIn_readsBack() {
        assertThat(read(loginWith(",\"way\":null", ""))).isInstanceOfSatisfying(SessionLogin.Kept.class,
                kept -> assertThat(kept.way()).isNull());
    }

    @Test
    void aLoginAsWritten_readsBack() {
        assertThat(read(loginWith("\"at\":1", "\"at\":1"))).isInstanceOf(SessionLogin.Kept.class);
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "\"v\":1|\"v\":2",
            "\"kind\":\"LOGIN\"|\"kind\":\"OTHER\"",
            "\"kind\":\"LOGIN\"|\"kind\":\"TEXT\"",
            "\"kind\":\"LOGIN\"|\"kind\":\"SIGN_IN\"",
            "\"at\":1|\"at\":1,\"more\":true",
            "\"at\":1|\"at\":1,\"at\":2",
            "\"at\":1|\"at\":null",
            "\"role\":\"GM\"|\"role\":\"KING\"",
            "\"timesBlocked\":0,|",
            "\"at\":1|\"at\":123456789012345678901234567890123456789",
    })
    void aLoginChanged_readsAsNone(String change) {
        String[] parts = change.split("\\|", -1);

        assertThat(read(loginWith(parts[0], parts[1]))).isNull();
    }

    @Test
    void textThatIsNotText_andWhatComesAfterTheValue_readAsNone() {
        assertThat(read("{\"v\":1,\"kind\":\"TEXT\",\"value\":\"a\"}")).isEqualTo("a");
        assertThat(read("{\"v\":1,\"kind\":\"TEXT\",\"value\":42}")).isNull();
        assertThat(read("{\"v\":1,\"kind\":\"TEXT\",\"value\":\"a\"} {}")).isNull();
        assertThat(read("{\"v\":1,\"kind\":\"TEXT\"}")).isNull();
        assertThat(read("{")).isNull();
    }

    /** A Telegram sign-in as written, its user's attribute {@code deep} holding {@code value}. */
    private static String telegramHolding(String value) {
        return "{\"v\":1,\"kind\":\"SIGN_IN\",\"value\":{\"registrationId\":\"telegram\",\"nameAttribute\":\"id\","
                + "\"attributes\":{\"id\":\"42\",\"deep\":" + value + "},\"idToken\":null,\"userInfo\":null,"
                + "\"userAuthorities\":[],\"authorities\":[]}}";
    }

    @Test
    void aSignInAsWritten_readsBack() {
        assertThat(read(telegramHolding("[[\"x\"]]"))).isInstanceOf(SecurityContextImpl.class);
    }

    @Test
    @Timeout(5)
    void attributesOverTheLimits_readAsNone_atOnce() {
        String deep = "[".repeat(40) + "]".repeat(40);
        String longText = "\"" + "x".repeat(16 * 1024 + 1) + "\"";
        String big = "[" + String.join(",", java.util.Collections.nCopies(20_000, "\"xxx\"")) + "]";
        String longNumber = "1".repeat(1_000);

        assertThat(read(telegramHolding(deep))).as("too deep").isNull();
        assertThat(read(telegramHolding(longText))).as("too long a text").isNull();
        assertThat(read(telegramHolding(big))).as("too big").isNull();
        assertThat(read(telegramHolding(longNumber))).as("too long a number").isNull();
    }

    @Test
    void aSignInWithBothOrNeitherOfAttributesAndAToken_readsAsNone() throws Exception {
        String google = written(signIn(google(), "google"));

        assertThat(read(google.replace("\"attributes\":null", "\"attributes\":{\"id\":\"1\"}"))).isNull();
        assertThat(read(telegramHolding("1").replace("\"attributes\":{\"id\":\"42\",\"deep\":1}", "\"attributes\":null")))
                .isNull();
        assertThat(read(telegramHolding("1").replace("\"nameAttribute\":\"id\"", "\"nameAttribute\":\"none\"")))
                .as("named by an attribute it does not have").isNull();
    }

    @Test
    void plainValues_areAsJsonReadsThemBack() {
        Map<String, Object> plain = SessionAttributeJson.plainMap(Map.of("int", 5L, "long", 5_000_000_000L,
                "big", new BigInteger("123456789012345678901234567890"), "float", 0.5f, "moment", NOW,
                "set", Set.of("a"), "nan", Double.NaN, "other", URI.create("https://example.com")));

        assertThat(plain).containsEntry("int", 5).containsEntry("long", 5_000_000_000L)
                .containsEntry("big", new BigInteger("123456789012345678901234567890")).containsEntry("float", 0.5)
                .containsEntry("moment", (int) NOW.getEpochSecond()).containsEntry("set", List.of("a"))
                .containsEntry("nan", "NaN").containsEntry("other", "https://example.com");
    }
}
