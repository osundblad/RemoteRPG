package se.eris.rrpg.remoterpg.config;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.core.serializer.support.SerializationFailedException;
import org.springframework.core.serializer.support.SerializingConverter;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.util.LinkedMultiValueMap;
import se.eris.rrpg.remoterpg.security.UserAccess;

import java.io.Serializable;
import java.net.URI;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** What a session attribute read from the database may be made of. */
@ExtendWith(OutputCaptureExtension.class)
class SessionAttributeReadingTests {

    private final SessionAttributeReading reading = new SessionAttributeReading(getClass().getClassLoader());
    private final SerializingConverter writing = new SerializingConverter();

    private Object roundTrip(Object attribute) {
        return reading.convert(writing.convert(attribute));
    }

    @Test
    void aGoogleSignIn_readsAsItWasWritten() throws Exception {
        Instant now = Instant.parse("2026-12-23T10:00:00Z");
        OidcIdToken token = new OidcIdToken("token", now, now.plusSeconds(3600),
                Map.of("iss", URI.create("https://accounts.google.com").toURL(), "sub", "1234",
                        "aud", List.of("client"), "email", "ann@example.com", "email_verified", true));
        DefaultOidcUser user = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        SecurityContextImpl context = new SecurityContextImpl(
                new OAuth2AuthenticationToken(user, user.getAuthorities(), "google"));

        assertThat(roundTrip(context)).isEqualTo(context);
    }

    @Test
    void aDiscordSignIn_withNestedAttributes_readsAsItWasWritten() {
        Map<String, Object> attributes = new LinkedHashMap<>();
        attributes.put("id", "80351110224678912");
        attributes.put("username", "Ann");
        attributes.put("flags", 64);
        attributes.put("avatar_decoration_data", new LinkedHashMap<>(Map.of("sku_id", "1", "expires_at", 2L)));
        attributes.put("roles", new ArrayList<>(List.of("a", "b")));
        DefaultOAuth2User user = new DefaultOAuth2User(List.of(new SimpleGrantedAuthority("OAUTH2_USER")),
                attributes, "id");
        SecurityContextImpl context = new SecurityContextImpl(
                new OAuth2AuthenticationToken(user, user.getAuthorities(), "discord"));

        assertThat(roundTrip(context)).isEqualTo(context);
    }

    @Test
    void aSignInUnderWay_andTheAppsOwnValues_readAsTheyWereWritten() {
        OAuth2AuthorizationRequest request = OAuth2AuthorizationRequest.authorizationCode()
                .authorizationUri("https://discord.com/oauth2/authorize").clientId("client")
                .redirectUri("https://eris.se/login/oauth2/code/discord").scopes(java.util.Set.of("identify"))
                .state("state").attributes(Map.of("registration_id", "discord")).build();
        UserAccess.KeptWith kept = new UserAccess.KeptWith(UUID.randomUUID(), 2);

        assertThat(roundTrip(request)).usingRecursiveComparison().isEqualTo(request);
        assertThat(roundTrip(kept)).isEqualTo(kept);
        assertThat(roundTrip("a one-time value 1766484000")).isEqualTo("a one-time value 1766484000");
    }

    @Test
    void aClassOutsideTheList_readsAsNone_andSaysSo(CapturedOutput output) {
        LinkedMultiValueMap<String, String> outside = new LinkedMultiValueMap<>();
        outside.add("a", "b");

        assertThat(roundTrip(outside)).isNull();
        assertThat(roundTrip(List.of(outside))).as("inside a list as well").isNull();
        assertThat(output).contains("A session attribute was refused, so it reads as none");
    }

    /** Nested lists, each in the one before. */
    private static Object nested(int depth) {
        Object inner = "end";
        for (int i = 0; i < depth; i++) {
            inner = new ArrayList<>(List.of(inner));
        }
        return inner;
    }

    @Test
    void anAttributeNestedDeeperThanTheLimit_readsAsNone() {
        assertThat(roundTrip(nested(10))).isEqualTo(nested(10));
        assertThat(roundTrip(nested(40))).isNull();
    }

    /**
     * Sets nested two to a level, each set holding both of the level below: reading them hashes each set over and over,
     * twice as often for each level. Deeper than the limit, they are refused before that, at once.
     */
    @Test
    @Timeout(10)
    void setsNestedToHashForever_areRefusedAtOnce() {
        Set<Object> root = new HashSet<>();
        Set<Object> a = root;
        Set<Object> b = new HashSet<>();
        for (int i = 0; i < 28; i++) {
            Set<Object> a2 = new HashSet<>();
            Set<Object> b2 = new HashSet<>();
            a2.add("x" + i);
            b2.add("y" + i);
            a.add(a2);
            a.add(b2);
            b.add(a2);
            b.add(b2);
            a = a2;
            b = b2;
        }
        assertThat(roundTrip(root)).isNull();
    }

    /** Not one of the kinds a session holds, though serializable and in the app's own package: still read. */
    record OwnValue(String text) implements Serializable {
    }

    @Test
    void theAppsOwnTypes_areRead_andBytesThatAreNoAttribute_fail() {
        assertThat(roundTrip(new OwnValue("x"))).isEqualTo(new OwnValue("x"));
        assertThatThrownBy(() -> reading.convert(new byte[] {1, 2, 3}))
                .isInstanceOf(SerializationFailedException.class);
    }
}
