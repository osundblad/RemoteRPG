package se.eris.rrpg.remoterpg.security;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.core.convert.converter.Converter;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.FactorGrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.AuthorizationGrantType;
import org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest;
import org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationResponseType;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.OidcUserInfo;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.oauth2.core.oidc.user.OidcUserAuthority;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.security.oauth2.core.user.OAuth2UserAuthority;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import tools.jackson.core.StreamReadConstraints;
import tools.jackson.core.StreamReadFeature;
import tools.jackson.core.json.JsonFactory;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import java.math.BigInteger;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/**
 * An HTTP session's attributes as the database keeps them (Spring Session JDBC): JSON of the few kinds the app's
 * sessions hold ({@link Kind}), each read into a record of its own and the object made from that. Never Java
 * serialization: what a row says names no class to make, and reading one takes no longer than its size, which is
 * limited ({@link #LIMITS}). The kinds are a sign-in (Google's, Discord's or Telegram's), a Google or Discord sign-in
 * under way (Spring's authorization request), what a sign-in was kept with ({@link UserAccess.SignInKept}), a campaign
 * login ({@link SessionLogin.Kept}) and text ({@link OneTimeValues}). Writing anything else fails, so an attribute added
 * without a kind of its own fails its tests. One that is not JSON of these kinds (a row kept before sessions were JSON,
 * or written some other way) reads as none, so its browser is signed out rather than every request of it failing.
 */
@Slf4j
public final class SessionAttributeJson {

    /**
     * What an ID token kept with a sign-in holds in place of the signed token itself, which nothing reads after the
     * sign-in: the session does not keep it ({@link SignIns#asKept}), so nobody reading the database can use it.
     */
    public static final String ID_TOKEN_NOT_KEPT = "not-kept";

    /** The version of the format, in every attribute: a later one reads as none here. */
    static final int VERSION = 1;

    /**
     * How big an attribute may be: a sign-in is a few kilobytes, a few levels deep, its longest text an address or a
     * name. Bigger reads as none, as soon as the limit is reached.
     */
    static final StreamReadConstraints LIMITS = StreamReadConstraints.builder()
            .maxDocumentLength(64 * 1024)
            .maxNestingDepth(32)
            .maxStringLength(16 * 1024)
            .maxNumberLength(32)
            .maxNameLength(256)
            .maxTokenCount(20_000)
            .build();

    private static final JsonMapper JSON = JsonMapper.builder(
                    JsonFactory.builder().streamReadConstraints(LIMITS).enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
                            .build())
            .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES,
                    DeserializationFeature.FAIL_ON_MISSING_CREATOR_PROPERTIES,
                    DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .build();

    private SessionAttributeJson() {
    }

    /** Writes an attribute as JSON of its kind; one of no kind sessions keep fails. */
    public static @NonNull Converter<Object, byte[]> writing() {
        return SessionAttributeJson::write;
    }

    /** Reads an attribute written as JSON of its kind; anything else reads as none. */
    public static @NonNull Converter<byte[], Object> reading() {
        return SessionAttributeJson::read;
    }

    /** The kinds of attribute sessions keep. */
    enum Kind {
        TEXT, SIGN_IN, SIGN_IN_UNDER_WAY, SIGN_IN_KEPT, LOGIN
    }

    /** An attribute as written: the format's version, its kind, and its value in the kind's own form. */
    record Stored(int v, Kind kind, JsonNode value) {
    }

    /** An attribute as written, before it is JSON. */
    private record Written(int v, Kind kind, Object value) {
    }

    static byte @NonNull [] write(@NonNull Object attribute) {
        Written written = switch (attribute) {
            case String text -> new Written(VERSION, Kind.TEXT, text);
            case SecurityContextImpl context -> new Written(VERSION, Kind.SIGN_IN, StoredSignIn.of(context));
            case OAuth2AuthorizationRequest request ->
                    new Written(VERSION, Kind.SIGN_IN_UNDER_WAY, StoredSignInUnderWay.of(request));
            case UserAccess.SignInKept kept -> new Written(VERSION, Kind.SIGN_IN_KEPT,
                    new StoredSignInKept(kept.provider(), kept.subject(), kept.timesBlocked()));
            case SessionLogin.Kept kept -> new Written(VERSION, Kind.LOGIN, StoredLogin.of(kept));
            default -> throw new IllegalArgumentException(
                    "Sessions keep no attribute of this kind: " + attribute.getClass().getName());
        };
        return JSON.writeValueAsBytes(written);
    }

    static @Nullable Object read(byte @NonNull [] bytes) {
        if (bytes.length == 0 || bytes[0] != '{') {
            log.warn("A session attribute was refused, so it reads as none: it is not JSON (kept before sessions were)");
            return null;
        }
        try {
            Stored stored = JSON.readValue(bytes, Stored.class);
            if (stored.v() != VERSION || stored.kind() == null || stored.value() == null) {
                log.warn("A session attribute was refused, so it reads as none: not of a version or kind kept here");
                return null;
            }
            return switch (stored.kind()) {
                case TEXT -> stored.value().isString() ? stored.value().stringValue() : refused("text that is not");
                case SIGN_IN -> JSON.treeToValue(stored.value(), StoredSignIn.class).toContext();
                case SIGN_IN_UNDER_WAY -> JSON.treeToValue(stored.value(), StoredSignInUnderWay.class).toRequest();
                case SIGN_IN_KEPT -> JSON.treeToValue(stored.value(), StoredSignInKept.class).toKept();
                case LOGIN -> JSON.treeToValue(withItsWay(stored.value()), StoredLogin.class).toKept();
            };
        } catch (RuntimeException broken) {
            // Not JSON of its kind, over a limit, or values the objects refuse; the message may quote the row
            log.warn("A session attribute was refused, so it reads as none: {}", broken.getClass().getSimpleName());
            return null;
        }
    }

    /**
     * A campaign login as it is kept now: one kept before logins named the way to sign in they were made with says
     * nothing of it, and still counts, so that nobody is out of their campaigns when the app is deployed.
     */
    private static JsonNode withItsWay(JsonNode login) {
        if (login instanceof ObjectNode fields && !fields.has("way")) {
            return fields.putNull("way");
        }
        return login;
    }

    private static @Nullable Object refused(String why) {
        log.warn("A session attribute was refused, so it reads as none: {}", why);
        return null;
    }

    /**
     * A value as JSON keeps it and reads it back: text, true or false, a whole number as the smallest of Integer, Long
     * and BigInteger that holds it, another number as a Double (text when it is not finite), a moment as its epoch
     * second, maps (their keys as text) and lists of these, and anything else as its text (a URL, say). A sign-in's
     * values are made so before it is kept ({@link SignIns#asKept}), so the one read back is the same.
     */
    public static @Nullable Object plain(@Nullable Object value) {
        return switch (value) {
            case null -> null;
            case String text -> text;
            case Boolean yes -> yes;
            case Byte _, Short _, Integer _, Long _ -> whole(BigInteger.valueOf(((Number) value).longValue()));
            case BigInteger number -> whole(number);
            case Number number -> Double.isFinite(number.doubleValue()) ? number.doubleValue() : number.toString();
            case Instant moment -> whole(BigInteger.valueOf(moment.getEpochSecond()));
            case Map<?, ?> map -> plainMap(map);
            case Collection<?> elements -> elements.stream().map(SessionAttributeJson::plain)
                    .collect(ArrayList::new, ArrayList::add, ArrayList::addAll);
            case Object[] elements -> plain(List.of(elements));
            default -> value.toString();
        };
    }

    /** A map with its keys as text and its values {@link #plain}, in its order. */
    public static @NonNull Map<String, Object> plainMap(@NonNull Map<?, ?> map) {
        Map<String, Object> plain = new LinkedHashMap<>();
        map.forEach((key, value) -> plain.put(String.valueOf(key), plain(value)));
        return plain;
    }

    /** The number as JSON reads it back: an Integer or a Long when it fits one. */
    private static Object whole(BigInteger number) {
        if (number.bitLength() < Integer.SIZE) {
            return number.intValue();
        }
        return number.bitLength() < Long.SIZE ? (Object) number.longValue() : number;
    }

    /** The values, when they are {@link #plain} already (JSON reads them back the same); otherwise this fails. */
    private static <T> T requirePlain(T values) {
        if (!Objects.equals(plain(values), values)) {
            throw new IllegalArgumentException("Sessions keep only plain values (text, numbers, maps and lists)");
        }
        return values;
    }

    /**
     * The attribute the user is named by: the one its user authority names when that holds its name, otherwise the
     * first that holds it (the name is all it decides).
     */
    static String nameAttributeOf(OAuth2User user) {
        String name = user.getName();
        Map<String, Object> attributes = user.getAttributes();
        return user.getAuthorities().stream()
                .filter(OAuth2UserAuthority.class::isInstance)
                .map(authority -> ((OAuth2UserAuthority) authority).getUserNameAttributeName())
                .filter(key -> key != null && attributes.get(key) != null
                        && attributes.get(key).toString().equals(name))
                .findFirst()
                .or(() -> attributes.entrySet().stream()
                        .filter(entry -> entry.getValue() != null && entry.getValue().toString().equals(name))
                        .map(Map.Entry::getKey)
                        .findFirst())
                .orElseThrow(() -> new IllegalArgumentException("A sign-in's user not named by an attribute"));
    }

    /**
     * A sign-in: its client's registration, the attribute its user is named by, its user's attributes (Discord's and
     * Telegram's) or its ID token's claims and user info (Google's), and the authorities of its user and of the
     * sign-in. The request details Spring adds (the address and session it was made from) are not kept.
     */
    record StoredSignIn(String registrationId, String nameAttribute, @Nullable Map<String, Object> attributes,
                        @Nullable StoredIdToken idToken, @Nullable Map<String, Object> userInfo,
                        List<StoredAuthority> userAuthorities, List<StoredAuthority> authorities) {

        static StoredSignIn of(SecurityContextImpl context) {
            if (!(context.getAuthentication() instanceof OAuth2AuthenticationToken token)) {
                throw new IllegalArgumentException("Sessions keep only Google's, Discord's and Telegram's sign-ins");
            }
            OAuth2User user = token.getPrincipal();
            List<StoredAuthority> own = user.getAuthorities().stream()
                    .map(authority -> StoredAuthority.of(authority, user)).toList();
            List<StoredAuthority> granted = token.getAuthorities().stream()
                    .map(authority -> StoredAuthority.of(authority, user)).toList();
            String nameAttribute = nameAttributeOf(user);
            if (user instanceof OidcUser oidc) {
                OidcIdToken idToken = oidc.getIdToken();
                return new StoredSignIn(token.getAuthorizedClientRegistrationId(), nameAttribute, null,
                        new StoredIdToken(idToken.getIssuedAt(), idToken.getExpiresAt(),
                                requirePlain(idToken.getClaims())),
                        oidc.getUserInfo() == null ? null : requirePlain(oidc.getUserInfo().getClaims()), own, granted);
            }
            return new StoredSignIn(token.getAuthorizedClientRegistrationId(), nameAttribute,
                    requirePlain(user.getAttributes()), null, null, own, granted);
        }

        SecurityContext toContext() {
            if ((idToken == null) == (attributes == null) || (idToken == null && userInfo != null)) {
                throw new IllegalArgumentException("A sign-in with both or neither of attributes and an ID token");
            }
            OidcIdToken token = idToken == null ? null
                    : new OidcIdToken(ID_TOKEN_NOT_KEPT, idToken.issuedAt(), idToken.expiresAt(), idToken.claims());
            OidcUserInfo info = userInfo == null ? null : new OidcUserInfo(userInfo);
            OAuth2User user = token != null
                    ? new DefaultOidcUser(authoritiesOf(userAuthorities, token, info, null), token, info,
                    nameAttribute)
                    : new DefaultOAuth2User(authoritiesOf(userAuthorities, null, null, attributes), attributes,
                    nameAttribute);
            return new SecurityContextImpl(new OAuth2AuthenticationToken(user,
                    authoritiesOf(authorities, token, info, attributes), registrationId));
        }

        private static List<GrantedAuthority> authoritiesOf(List<StoredAuthority> stored, @Nullable OidcIdToken token,
                                                            @Nullable OidcUserInfo info,
                                                            @Nullable Map<String, Object> attributes) {
            return stored.stream().map(authority -> authority.toAuthority(token, info, attributes)).toList();
        }
    }

    /** An ID token without the signed token itself ({@link #ID_TOKEN_NOT_KEPT}): when it was issued and expires, its claims. */
    record StoredIdToken(Instant issuedAt, Instant expiresAt, Map<String, Object> claims) {
    }

    /**
     * An authority: its name; when the factor it stands for was used ({@code issuedAt}, for a factor's); and, for the
     * user's own authority ({@code user}), the attribute that one names the user by, its attributes those of the user.
     */
    record StoredAuthority(String authority, @Nullable Instant issuedAt, boolean user,
                           @Nullable String userNameAttribute) {

        static StoredAuthority of(GrantedAuthority authority, OAuth2User user) {
            return switch (authority) {
                case OidcUserAuthority oidc when user instanceof OidcUser oidcUser
                        && Objects.equals(oidc.getIdToken(), oidcUser.getIdToken())
                        && Objects.equals(oidc.getUserInfo(), oidcUser.getUserInfo()) ->
                        new StoredAuthority(oidc.getAuthority(), null, true, oidc.getUserNameAttributeName());
                case OidcUserAuthority _ -> throw new IllegalArgumentException("An OpenID authority of another user");
                case OAuth2UserAuthority plain when !(user instanceof OidcUser)
                        && plain.getAttributes().equals(user.getAttributes()) ->
                        new StoredAuthority(plain.getAuthority(), null, true, plain.getUserNameAttributeName());
                case OAuth2UserAuthority _ -> throw new IllegalArgumentException("A user authority of another user");
                case FactorGrantedAuthority factor ->
                        new StoredAuthority(factor.getAuthority(), factor.getIssuedAt(), false, null);
                case SimpleGrantedAuthority simple -> new StoredAuthority(simple.getAuthority(), null, false, null);
                default -> throw new IllegalArgumentException(
                        "Sessions keep no authority of this kind: " + authority.getClass().getName());
            };
        }

        GrantedAuthority toAuthority(@Nullable OidcIdToken token, @Nullable OidcUserInfo info,
                                     @Nullable Map<String, Object> attributes) {
            if (user) {
                if (token != null) {
                    return userNameAttribute == null ? new OidcUserAuthority(authority, token, info)
                            : new OidcUserAuthority(authority, token, info, userNameAttribute);
                }
                return userNameAttribute == null ? new OAuth2UserAuthority(authority, attributes)
                        : new OAuth2UserAuthority(authority, attributes, userNameAttribute);
            }
            if (issuedAt != null) {
                return FactorGrantedAuthority.withAuthority(authority).issuedAt(issuedAt).build();
            }
            return new SimpleGrantedAuthority(authority);
        }
    }

    /**
     * A Google or Discord sign-in under way, from the redirect to the provider to the return: Spring's authorization
     * request for an authorization code, its parameters and attributes text (the state, the PKCE verifier, OpenID's
     * nonce).
     */
    record StoredSignInUnderWay(String authorizationUri, String clientId, @Nullable String redirectUri,
                                Set<String> scopes, @Nullable String state, Map<String, Object> additionalParameters,
                                String authorizationRequestUri, Map<String, Object> attributes) {

        static StoredSignInUnderWay of(OAuth2AuthorizationRequest request) {
            if (!AuthorizationGrantType.AUTHORIZATION_CODE.equals(request.getGrantType())
                    || !OAuth2AuthorizationResponseType.CODE.equals(request.getResponseType())) {
                throw new IllegalArgumentException("Sessions keep only sign-ins with an authorization code");
            }
            return new StoredSignInUnderWay(request.getAuthorizationUri(), request.getClientId(),
                    request.getRedirectUri(), request.getScopes(), request.getState(),
                    requirePlain(request.getAdditionalParameters()), request.getAuthorizationRequestUri(),
                    requirePlain(request.getAttributes()));
        }

        OAuth2AuthorizationRequest toRequest() {
            return OAuth2AuthorizationRequest.authorizationCode()
                    .authorizationUri(authorizationUri)
                    .clientId(clientId)
                    .redirectUri(redirectUri)
                    .scopes(scopes)
                    .state(state)
                    .additionalParameters(additionalParameters)
                    .authorizationRequestUri(authorizationRequestUri)
                    .attributes(attributes)
                    .build();
        }
    }

    /** What a sign-in was kept with ({@link UserAccess.SignInKept}). */
    record StoredSignInKept(SignInProvider provider, String subject, int timesBlocked) {

        UserAccess.SignInKept toKept() {
            return new UserAccess.SignInKept(Objects.requireNonNull(provider), Objects.requireNonNull(subject),
                    timesBlocked);
        }
    }

    /** A campaign login ({@link SessionLogin.Kept}), its participant's place and role as {@link ParticipantPrincipal}. */
    record StoredLogin(UUID participantId, UUID sessionId, Role role, boolean asPlayer, boolean visiting, long at,
                       int timesBlocked, @Nullable UUID userId, @Nullable Boolean visitMarked, @Nullable UUID way) {

        static StoredLogin of(SessionLogin.Kept kept) {
            ParticipantPrincipal login = kept.login();
            return new StoredLogin(login.participantId(), login.sessionId(), login.role(), login.asPlayer(),
                    login.visiting(), kept.at(), kept.timesBlocked(), kept.userId(), kept.visitMarked(),
                    kept.way());
        }

        SessionLogin.Kept toKept() {
            return new SessionLogin.Kept(new ParticipantPrincipal(Objects.requireNonNull(participantId),
                    Objects.requireNonNull(sessionId), Objects.requireNonNull(role), asPlayer, visiting), at,
                    timesBlocked, userId, visitMarked, way);
        }
    }
}
