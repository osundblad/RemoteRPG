package se.eris.rrpg.remoterpg;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.jspecify.annotations.Nullable;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.boot.cloud.CloudPlatform;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.core.env.Environment;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.security.web.util.matcher.RequestMatcher;
import org.springframework.web.servlet.function.RequestPredicate;
import org.springframework.web.servlet.function.RouterFunction;
import org.springframework.web.servlet.function.RouterFunctions;
import org.springframework.web.servlet.function.ServerRequest;
import org.springframework.web.servlet.function.ServerResponse;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.Users;

import java.net.InetAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.time.InstantSource;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Collectors;

import static org.springframework.web.util.HtmlUtils.htmlEscape;

/**
 * A sign-in for development only, where Google, Discord and Telegram are not set up: the page {@value #PATH} signs the
 * browser in as one of a few made-up users, as if Google had (see {@link Persona}). It is on with the
 * {@code dev-sign-in} profile ({@code ./mvnw spring-boot:test-run -Dspring-boot.run.profiles=dev-sign-in}), which also
 * turns the hosting gate on and makes the superadmin persona a superadmin (see docs/develop.md). Like
 * {@link DevContainersConfiguration} it lives in the test sources, so it never reaches the production jar; a
 * functional route rather than a controller, so the component scan of the tests never picks it up.
 */
@TestConfiguration(proxyBeanMethods = false)
class DevSignInConfiguration {

    /** Under {@code /api/auth}, which is open to everyone (see SecurityConfig) and proxied by {@code ng serve}. */
    static final String PATH = "/api/auth/dev";
    /** The page's {@code ?as=} for signing out, to be a guest. */
    static final String GUEST = "guest";
    /** Marks the form the page sends itself, the one {@code ?as=} asked for. */
    private static final String CHOSEN = " id=\"chosen\"";

    /**
     * The made-up users. A new one starts as the persona says (the superadmin by its email in the profile, the admin
     * approved and an admin, the user approved, the pending one waiting); later changes, e.g. on the Users page, are
     * kept.
     */
    enum Persona {
        SUPERADMIN("Sigrid", "superadmin"),
        ADMIN("Ada", "admin"),
        USER("Ulla", "approved user"),
        PENDING("Pelle", "waiting for approval");

        final String firstName;
        final String description;

        Persona(String name, String description) {
            this.firstName = name;
            this.description = description;
        }

        String key() {
            return name().toLowerCase();
        }

        String email() {
            return key() + "@dev.test";
        }

        static Optional<Persona> of(String key) {
            return Arrays.stream(values()).filter(p -> p.key().equals(key)).findFirst();
        }
    }

    @Bean
    @ConditionalOnBooleanProperty("rrpg.dev.sign-in")
    RunKey devSignInKey(@Value("${rrpg.dev.sign-in-key:}") String key) {
        return new RunKey(key, InstantSource.system());
    }

    /**
     * The page's routes, there only for a request {@linkplain #fromThisMachine(HttpServletRequest) from this
     * machine}: for any other the path is unknown, and the app answers it as it answers any unknown path under
     * {@code /api/auth}, as a backend without the page would.
     */
    @Bean
    @ConditionalOnBooleanProperty("rrpg.dev.sign-in")
    RouterFunction<ServerResponse> devSignIn(Users users, AppUserRepository appUsers, RunKey key) {
        DevSignIn signIn = new DevSignIn(users, appUsers, key);
        RequestPredicate thisMachine = request -> fromThisMachine(request.servletRequest());
        return RouterFunctions.route()
                .GET(PATH, thisMachine, signIn::page)
                .POST(PATH, thisMachine, signIn::signIn)
                .POST(PATH + "/sign-out", thisMachine, signIn::signOut)
                .build();
    }

    /**
     * The made-up users' sign-in answers this machine only (Angular's development server proxies from it too):
     * anyone who reaches the backend from elsewhere could otherwise sign in as the made-up superadmin of the
     * development data. The development backend listens on this machine's loopback address only (the
     * {@code loopback} profile of {@link TestRemoteRpgApplication}), but a developer may open it to the network on
     * purpose (see docs/develop.md), and the tests' servers listen on every network interface. For others the page is
     * not there at all: neither its filter chain nor its routes match, so they get the app's own answer for an unknown
     * path, headers and body alike, and cannot tell that a development backend runs here. The request must also name
     * this machine as its host, so that a web page whose own name was pointed at 127.0.0.1 (DNS rebinding) is turned
     * away, as is a browser on the network that opens this machine's address, and carry no forwarding header, so that
     * what a proxy on this machine says it forwards is too (Angular's proxy keeps the host, localhost, and adds none).
     * The host is what the client says: a relay of this machine's loopback put on the network (ng serve --host 0.0.0.0,
     * ssh -L or -R bound to every interface, socat, kubectl port-forward --address 0.0.0.0) connects from loopback and
     * lets a client that writes "localhost" through, which no header check can tell apart, so keep those off the
     * network.
     */
    static boolean fromThisMachine(HttpServletRequest request) {
        boolean forwarded = FORWARDING_HEADERS.stream().anyMatch(name -> request.getHeader(name) != null);
        return isLoopback(request.getRemoteAddr()) && namesThisMachine(request.getServerName()) && !forwarded;
    }

    /** The page's paths: {@value #PATH} and what lies under it. */
    private static final RequestMatcher PAGE_PATHS = PathPatternRequestMatcher.withDefaults().matcher(PATH + "/**");

    /** The page's paths, for a request {@linkplain #fromThisMachine(HttpServletRequest) from this machine} only. */
    private static final RequestMatcher PAGE_FROM_THIS_MACHINE =
            request -> PAGE_PATHS.matches(request) && fromThisMachine(request);

    /**
     * Whether Spring Boot is set to take a request's address from the headers a proxy sends: Tomcat's RemoteIpValve
     * (the strategy {@code web-server} or {@code native}, a cloud platform, or Tomcat's remote IP header set) or Spring's
     * ForwardedHeaderFilter (the strategy {@code framework}). A client on a private network could then name 127.0.0.1
     * itself, and the valve or the filter takes the header away before the page's filter would see it.
     */
    static boolean addressesFromHeaders(Environment environment) {
        if (!environment.getProperty("server.tomcat.remoteip.remote-ip-header", "").isBlank()
                || !environment.getProperty("server.tomcat.remoteip.protocol-header", "").isBlank()) {
            return true;
        }
        for (String name : List.of("server.request.header.forwarded.strategy", "server.forward-headers-strategy")) {
            String strategy = environment.getProperty(name, "");
            if (!strategy.isBlank()) {
                return !"none".equalsIgnoreCase(strategy.trim());
            }
        }
        CloudPlatform platform = CloudPlatform.getActive(environment);
        return platform != null && platform.isUsingForwardHeaders();
    }

    /** Headers by which a proxy says whom it passes a request on for. */
    private static final List<String> FORWARDING_HEADERS =
            List.of("Forwarded", "X-Forwarded-For", "X-Forwarded-Host", "X-Real-IP");

    /** Whether the request's host (from its Host header) is a name or address of this machine itself. */
    static boolean namesThisMachine(@Nullable String host) {
        if (host == null) {
            return false;
        }
        String bare = host.startsWith("[") && host.endsWith("]") ? host.substring(1, host.length() - 1) : host;
        return "localhost".equalsIgnoreCase(bare) || isLoopback(bare);
    }

    /** Whether the address (an IP address as the servlet container gives it, never looked up) is a loopback one. */
    static boolean isLoopback(@Nullable String address) {
        if (address == null) {
            return false;
        }
        try {
            return InetAddress.ofLiteral(address).isLoopbackAddress();
        } catch (IllegalArgumentException notAnAddress) {
            return false;
        }
    }

    /**
     * The page's own security: its forms post the CSRF token as a form field, which the app's own rules do not read
     * (only its header, see SecurityConfig, as a field would be read from the body, and a file upload's whole body be
     * parsed for it). The forms are no file uploads, and the page is for development only.
     */
    @Bean
    @Order(Ordered.HIGHEST_PRECEDENCE)
    @ConditionalOnBooleanProperty("rrpg.dev.sign-in")
    SecurityFilterChain devSignInSecurity(HttpSecurity http, Environment environment) {
        if (addressesFromHeaders(environment)) {
            throw new IllegalStateException("The development sign-in answers this machine only, by the connection's"
                    + " address, which forwarded headers would set here: run it without a forwarded-header strategy,"
                    + " Tomcat's remote IP headers or a cloud platform");
        }
        return http.securityMatcher(PAGE_FROM_THIS_MACHINE)
                .authorizeHttpRequests(requests -> requests.anyRequest().permitAll())
                .csrf(csrf -> csrf
                        .csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
                        .csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler()))
                .build();
    }

    /**
     * The key of this run, which dev:local makes, hands the backend and puts in the address it opens; none without
     * dev:local. It does its work once: the first time the page sends a form itself with it, it is forgotten, and it
     * is no good after {@link #LIFETIME} either, as dev:local opens the address as soon as the servers answer. The
     * address is seen elsewhere too (in the arguments of the program that opens the browser, in the browser's
     * history), but by then it is spent.
     */
    static final class RunKey {

        /** How long after the backend starts the key is still good. */
        static final Duration LIFETIME = Duration.ofMinutes(10);

        private final InstantSource clock;
        /** The key and until when it is good, or null once spent, expired or never given. */
        private final AtomicReference<@Nullable Issued> issued = new AtomicReference<>();

        private record Issued(byte[] key, Instant until) {
        }

        RunKey(String key, InstantSource clock) {
            this.clock = clock;
            issue(key);
        }

        /** Takes the key (none when empty) as a new run's, good for {@link #LIFETIME} from now. */
        void issue(String key) {
            issued.set(key.isEmpty() ? null
                    : new Issued(key.getBytes(StandardCharsets.UTF_8), clock.instant().plus(LIFETIME)));
        }

        /**
         * Whether the given key is this run's and still good, spending it if so: it says yes once only, also to
         * requests that come at the same time. A wrong key spends nothing.
         */
        boolean spend(String given) {
            Issued current = issued.get();
            if (current == null || !MessageDigest.isEqual(current.key(), given.getBytes(StandardCharsets.UTF_8))) {
                return false;
            }
            if (clock.instant().isAfter(current.until())) {
                issued.compareAndSet(current, null);
                return false;
            }
            return issued.compareAndSet(current, null);
        }
    }

    /** The page and the sign-in itself. */
    static class DevSignIn {

        private final Users users;
        private final AppUserRepository appUsers;
        private final RunKey key;

        DevSignIn(Users users, AppUserRepository appUsers, RunKey key) {
            this.users = users;
            this.appUsers = appUsers;
            this.key = key;
        }

        /**
         * A form per persona, and one to sign out; each posts with the CSRF token the server checks. With
         * {@code ?as=} a persona's key (or {@code guest}, to sign out), as {@code npm run dev:local -- --sign-in=user}
         * opens it, the page sends that form itself once it has loaded: still a post with the token. Only when the
         * browser says nothing sent it there ({@code Sec-Fetch-Site} {@code none}) and the address has this run's
         * {@linkplain RunKey key}, which dev:local adds, which only dev:local knows and which works once: a link made
         * anywhere else, in a page, a note or a mail, and the same address opened again, get the page with that form
         * marked, to press.
         */
        ServerResponse page(ServerRequest request) {
            HttpServletRequest servlet = request.servletRequest();
            CsrfToken csrf = (CsrfToken) servlet.getAttribute(CsrfToken.class.getName());
            String hidden = "<input type=\"hidden\" name=\"%s\" value=\"%s\">"
                    .formatted(htmlEscape(csrf.getParameterName()), htmlEscape(csrf.getToken()));
            String current = UserAccess.signIn(servlet).flatMap(UserAccess::accountOf)
                    .map(account -> "Signed in as <strong>" + htmlEscape(String.valueOf(account.email()))
                            + "</strong>.")
                    .orElse("Not signed in: you are a guest.");
            Optional<String> asked = request.param("as");
            Optional<Persona> chosen = asked.flatMap(Persona::of);
            boolean guest = asked.filter(GUEST::equals).isPresent();
            // The key is spent only when it does its work, so asked last.
            boolean byHand = (chosen.isPresent() || guest) && "none".equals(servlet.getHeader("Sec-Fetch-Site"))
                    && request.param("key").map(key::spend).orElse(false);
            String personas = Arrays.stream(Persona.values())
                    .map(p -> ("<form method=\"post\" action=\"%s\"%s>%s<input type=\"hidden\" name=\"as\""
                            + " value=\"%s\"><button type=\"submit\">%s</button> %s, %s</form>")
                            .formatted(PATH, chosen.filter(p::equals).isPresent() ? CHOSEN : "", hidden, p.key(),
                                    p.firstName, p.description, p.email()))
                    .collect(Collectors.joining("\n"));
            String going = chosen.map(p -> byHand
                            ? "<p><strong>Signing in as " + p.firstName + "...</strong></p>"
                            : "<p><strong>Press " + p.firstName + " below to sign in as " + p.firstName
                            + "</strong>: a link signs nobody in by itself.</p>")
                    .or(() -> guest
                            ? Optional.of(byHand ? "<p><strong>Signing out...</strong></p>"
                            : "<p><strong>Press Sign out below to sign out</strong>: a link signs nobody out by"
                            + " itself.</p>")
                            : Optional.empty())
                    .or(() -> asked.map(name -> "<p><strong>No development user called "
                            + htmlEscape(name) + "</strong>: pick one below.</p>"))
                    .orElse("");
            // Sends the chosen form; this page's own filter chain sets no content security policy.
            String send = (chosen.isPresent() || guest) && byHand
                    ? "<script>document.getElementById('chosen').submit()</script>"
                    : "";
            String html = """
                    <!doctype html>
                    <html lang="en"><head><meta charset="utf-8"><title>Development sign-in</title>
                    <style>body{font-family:system-ui;background:#16171c;color:#e8e9ee;padding:1rem 2rem}
                    form{margin:.5rem 0}button{min-width:6rem}a{color:#8ea4ff}</style></head>
                    <body><h1>Development sign-in</h1>
                    %s<p>%s Signing in starts a new browser session: campaign logins of this browser end.</p>
                    %s
                    <form method="post" action="%s/sign-out"%s>%s<button type="submit">Sign out</button></form>
                    <p><a href="/">Back to RemoteRPG</a></p>%s</body></html>
                    """.formatted(going, current, personas, PATH, guest ? CHOSEN : "", hidden, send);
            return ServerResponse.ok().contentType(MediaType.TEXT_HTML).body(html);
        }

        /** Signs the browser in as the persona, in a new session, as a Google sign-in would, then goes home. */
        ServerResponse signIn(ServerRequest request) {
            Optional<Persona> persona = request.param("as").flatMap(Persona::of);
            if (persona.isEmpty()) {
                return ServerResponse.badRequest().body("No such development user");
            }
            OAuth2AuthenticationToken token = token(persona.get());
            Users.Account account = UserAccess.accountOf(token).orElseThrow();
            boolean isNew = users.userOf(account).isEmpty();
            // Not linked to whoever was signed in on the browser: each persona stays a user of their own.
            Users.Recorded recorded = users.record(account, null);
            if (isNew) {
                startAs(persona.get(), users.userOf(account).orElseThrow());
            }
            HttpServletRequest servlet = request.servletRequest();
            newSession(servlet);
            SecurityContext context = SecurityContextHolder.createEmptyContext();
            context.setAuthentication(token);
            // Kept as long as a real sign-in's session; where HttpSessionSecurityContextRepository keeps it, and
            // UserAccess reads it from.
            SessionLogin.prepareForLogin(servlet);
            servlet.getSession(true).setAttribute(
                    HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY, context);
            // As SignIns keeps it for a real sign-in: it counts only until the persona is blocked next
            UserAccess.keepSignIn(servlet.getSession(true), account, recorded.timesBlocked());
            return ServerResponse.seeOther(URI.create("/")).build();
        }

        /** Ends the browser's session: its sign-in and its campaign logins. */
        ServerResponse signOut(ServerRequest request) {
            newSession(request.servletRequest());
            return ServerResponse.seeOther(URI.create("/")).build();
        }

        private static void newSession(HttpServletRequest request) {
            HttpSession session = request.getSession(false);
            if (session != null) {
                session.invalidate();
            }
            SecurityContextHolder.clearContext();
        }

        private void startAs(Persona persona, AppUser user) {
            switch (persona) {
                case ADMIN -> {
                    user.setStatus(UserStatus.APPROVED);
                    user.setAdmin(true);
                }
                case USER -> user.setStatus(UserStatus.APPROVED);
                case SUPERADMIN, PENDING -> {
                    return;
                }
            }
            appUsers.save(user);
        }

        /** What Google would give for the persona: a subject, a verified email and a name. */
        static OAuth2AuthenticationToken token(Persona persona) {
            Map<String, Object> attributes = Map.of(
                    "sub", "dev-" + persona.key(),
                    "email", persona.email(),
                    "email_verified", true,
                    "name", persona.firstName);
            DefaultOAuth2User user = new DefaultOAuth2User(List.of(), attributes, "sub");
            return new OAuth2AuthenticationToken(user, user.getAuthorities(), SignInProvider.GOOGLE.registrationId());
        }
    }
}
