package se.eris.rrpg.remoterpg.config;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.core.serializer.support.SerializationFailedException;
import org.springframework.core.serializer.support.SerializingConverter;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserRequest;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.core.AuthorizationGrantType;
import org.springframework.security.oauth2.core.OAuth2AccessToken;
import org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.OidcUserInfo;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.oauth2.core.oidc.user.OidcUserAuthority;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.oauth2.core.user.OAuth2UserAuthority;
import org.springframework.util.LinkedMultiValueMap;
import se.eris.rrpg.remoterpg.security.SignIns;
import se.eris.rrpg.remoterpg.security.UserAccess;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.ObjectOutputStream;
import java.io.OutputStream;
import java.io.Serializable;
import java.net.URI;
import java.time.Instant;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.util.AbstractMap;
import java.util.ArrayList;
import java.util.BitSet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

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

    /** Google's token as Spring makes it, its issuer a URL, with the authorities Spring's user service gives. */
    private static DefaultOidcUser googleAsLoaded() throws Exception {
        Instant now = Instant.parse("2026-12-23T10:00:00Z");
        OidcIdToken token = new OidcIdToken("token", now, now.plusSeconds(3600),
                Map.of("iss", URI.create("https://accounts.google.com").toURL(), "sub", "1234",
                        "aud", List.of("client"), "email", "ann@example.com", "email_verified", true,
                        "iat", now, "exp", now.plusSeconds(3600)));
        OidcUserInfo info = new OidcUserInfo(Map.of("sub", "1234", "name", "Ann", "picture", "https://x/a.png"));
        return new DefaultOidcUser(List.of(new OidcUserAuthority(token, info),
                new SimpleGrantedAuthority("SCOPE_openid"), new SimpleGrantedAuthority("SCOPE_email"),
                new SimpleGrantedAuthority("SCOPE_profile")), token, info, "sub");
    }

    private static OidcUserRequest googleRequest(OidcIdToken token) {
        ClientRegistration google = ClientRegistration.withRegistrationId("google").clientId("client")
                .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
                .redirectUri("{baseUrl}/login/oauth2/code/{registrationId}")
                .authorizationUri("https://accounts.google.com/o/oauth2/v2/auth")
                .tokenUri("https://oauth2.googleapis.com/token").userNameAttributeName("sub").build();
        return new OidcUserRequest(google, new OAuth2AccessToken(OAuth2AccessToken.TokenType.BEARER, "access",
                Instant.now(), Instant.now().plusSeconds(60)), token);
    }

    @Test
    void aGoogleSignIn_asTheAppKeepsIt_readsAsItWasWritten() throws Exception {
        DefaultOidcUser loaded = googleAsLoaded();
        OidcUser user = SignIns.withoutUrls(loaded, googleRequest(loaded.getIdToken()));
        SecurityContextImpl context = new SecurityContextImpl(
                new OAuth2AuthenticationToken(user, user.getAuthorities(), "google"));

        assertThat(roundTrip(context)).isEqualTo(context);
    }

    /** A URL looks its host up when hashed (a set or a map's key does that as it is read): none is read. */
    @Test
    void aUrl_readsAsNone() throws Exception {
        DefaultOidcUser loaded = googleAsLoaded();
        Map<Object, String> keyedByUrl = new HashMap<>(Map.of(URI.create("http://example.invalid/").toURL(), "x"));

        assertThat(roundTrip(new SecurityContextImpl(
                new OAuth2AuthenticationToken(loaded, loaded.getAuthorities(), "google")))).isNull();
        assertThat(roundTrip(keyedByUrl)).isNull();
    }

    @Test
    void aDiscordSignIn_withNestedAttributes_readsAsItWasWritten() {
        Map<String, Object> attributes = new LinkedHashMap<>();
        attributes.put("id", "80351110224678912");
        attributes.put("username", "Ann");
        attributes.put("flags", 64);
        attributes.put("avatar_decoration_data", new LinkedHashMap<>(Map.of("sku_id", "1", "expires_at", 2L)));
        attributes.put("collectibles", new LinkedHashMap<>(Map.of("nameplate", new LinkedHashMap<>(
                Map.of("sku_id", "2", "asset", "nameplates/a/", "label", "A", "palette", "crimson")))));
        attributes.put("primary_guild", new LinkedHashMap<>(Map.of("identity_guild_id", "3", "tag", "ABC",
                "identity_enabled", true)));
        attributes.put("roles", new ArrayList<>(List.of("a", "b")));
        List<GrantedAuthority> authorities = List.of(new OAuth2UserAuthority(attributes),
                new SimpleGrantedAuthority("SCOPE_identify"), new SimpleGrantedAuthority("SCOPE_email"));
        DefaultOAuth2User user = new DefaultOAuth2User(authorities, attributes, "id");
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

    /**
     * Sets nested a few to a level, each holding every set of the level below, shallow enough for the filter's limits
     * and a hundred objects in all: hashing them takes hours. Refused at once, by their weight.
     */
    @Test
    @Timeout(value = 10, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
    void setsNestedWide_withinTheDepthLimit_areRefusedAtOnce() {
        Set<Object> root = new HashSet<>();
        root.add("root");
        List<Set<Object>> above = List.of(root);
        for (int level = 0; level < 12; level++) {
            List<Set<Object>> below = new ArrayList<>();
            for (int i = 0; i < 8; i++) {
                Set<Object> set = new HashSet<>();
                set.add(level + "-" + i);
                below.add(set);
            }
            above.forEach(set -> set.addAll(below));
            above = below;
        }
        assertThat(roundTrip(root)).isNull();
    }

    /** Counts how often it is hashed. */
    record Counted(int id) implements Serializable {
        static final AtomicLong HASHED = new AtomicLong();

        @Override
        public int hashCode() {
            HASHED.incrementAndGet();
            return id;
        }
    }

    /**
     * Sets read inside the set they are in hash it half made, with all it holds so far, while it weighs nothing yet:
     * refused at the first, so the hashing stays within what the weight allows.
     */
    @Test
    void setsHashingTheSetStillBeingReadAroundThem_areRefusedAtTheFirst() {
        Set<Object> heavy = new LinkedHashSet<>();
        for (int i = 0; i < 64; i++) {
            heavy.add(new Counted(i));
        }
        Set<Object> around = new LinkedHashSet<>();
        Object[] hashers = new Object[300];
        for (int j = 0; j < hashers.length; j++) {
            Set<Object> hasher = new HashSet<>();
            hasher.add(around);
            hashers[j] = hasher;
        }
        for (int i = 0; i < 300; i++) {
            around.add(new LinkedHashSet<>(List.of(heavy, i)));
        }
        around.add(hashers);
        byte[] bytes = writing.convert(around);

        Counted.HASHED.set(0);
        assertThat(reading.convert(bytes)).isNull();
        // Reading the sets inside takes some 40,000 hashes; each set holding the one around it, 20,000 more (5.7 million)
        assertThat(Counted.HASHED.get()).isLessThan(100_000);
    }

    /**
     * A set holding the list that holds it, which fails as it is read (sets holding each other would hash without end,
     * a stack overflow): it reads as none rather than failing every request of the browser, while a list held twice
     * reads as it was written.
     */
    @Test
    void anObjectHoldingWhatHoldsIt_readsAsNone() {
        List<Object> holder = new ArrayList<>();
        Set<Object> set = new HashSet<>();
        set.add(holder);
        holder.add(set);
        List<Object> shared = new ArrayList<>(List.of("x"));
        List<Object> twice = new ArrayList<>(List.of(shared, new HashSet<>(Set.of(shared))));

        assertThat(roundTrip(holder)).isNull();
        assertThat(roundTrip(twice)).isEqualTo(twice);
    }

    /** Map entries hash their key and value: sets nested wide through them weigh as much as through sets. */
    @Test
    @Timeout(value = 10, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
    void setsNestedWideThroughMapEntries_areRefusedAtOnce() {
        Set<Object> root = new HashSet<>();
        List<Set<Object>> above = List.of(root);
        for (int level = 0; level < 7; level++) {
            List<Set<Object>> below = new ArrayList<>();
            for (int i = 0; i < 8; i++) {
                Set<Object> set = new HashSet<>();
                set.add(level + "-" + i);
                below.add(set);
            }
            for (Set<Object> set : above) {
                for (Set<Object> inner : below) {
                    set.add(new AbstractMap.SimpleEntry<>(inner.iterator().next(), inner));
                }
            }
            above = below;
        }
        assertThat(roundTrip(root)).isNull();
    }

    /** A big number's hash goes through all of it: one of 8,750 bytes weighs as much as 2,200 objects. */
    @Test
    void bigNumbersWeighByTheirSize() {
        BigInteger big = BigInteger.ONE.shiftLeft(70_000);
        List<Object> many = new ArrayList<>();
        for (int i = 0; i < 60; i++) {
            many.add(new HashSet<>(Set.of(big, i)));
        }

        assertThat(roundTrip(big)).isEqualTo(big);
        assertThat(roundTrip(new BigDecimal(big, 2))).isEqualTo(new BigDecimal(big, 2));
        assertThat(roundTrip(many)).isNull();
    }

    /** Writes each "#..." placeholder as the target: after the first, as a reference back to it. */
    private static final class Repeating extends ObjectOutputStream {
        private final Object target;

        Repeating(OutputStream out, Object target) throws IOException {
            super(out);
            this.target = target;
            enableReplaceObject(true);
        }

        @Override
        protected Object replaceObject(Object object) {
            return object instanceof String text && text.startsWith("#") ? target : object;
        }
    }

    /**
     * A set listing one set over and over hashes it each time, though the copies count once in its weight: the
     * references an attribute may list bound that.
     */
    @Test
    void aSetListingOneSetOverAndOver_isRefused() throws IOException {
        Set<Object> heavy = new HashSet<>();
        for (int i = 0; i < 64; i++) {
            heavy.add(new Counted(i));
        }
        Set<Object> listing = new HashSet<>(16, 1000f);
        for (int i = 0; i < 5_000; i++) {
            listing.add("#" + i);
        }
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ObjectOutputStream out = new Repeating(bytes, heavy)) {
            out.writeObject(listing);
        }

        Counted.HASHED.set(0);
        assertThat(reading.convert(bytes.toByteArray())).isNull();
        assertThat(Counted.HASHED.get())
                .isLessThan(SessionAttributeReading.MAX_REFERENCES * SessionAttributeReading.MAX_WEIGHT);
    }

    /** A bit set's hash goes through all its words, as a big number's does. */
    @Test
    void bitSetsWeighByTheirSize() {
        BitSet big = new BitSet();
        big.set(150_000);
        List<Object> many = new ArrayList<>();
        for (int i = 0; i < 60; i++) {
            many.add(new HashSet<>(Set.of(big, i)));
        }

        assertThat(roundTrip(big)).isEqualTo(big);
        assertThat(roundTrip(many)).isNull();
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
