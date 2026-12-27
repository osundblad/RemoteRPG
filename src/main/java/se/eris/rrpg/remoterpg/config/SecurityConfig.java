package se.eris.rrpg.remoterpg.config;

import jakarta.servlet.DispatcherType;
import jakarta.servlet.http.HttpServletRequest;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.security.oauth2.client.autoconfigure.OAuth2ClientProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.config.ObjectPostProcessor;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserService;
import org.springframework.security.oauth2.client.userinfo.DefaultOAuth2UserService;
import org.springframework.security.oauth2.client.web.OAuth2AuthorizationRequestRedirectFilter;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.security.web.DefaultRedirectStrategy;
import org.springframework.security.web.authentication.AuthenticationFailureHandler;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.web.authentication.session.ChangeSessionIdAuthenticationStrategy;
import org.springframework.security.web.authentication.session.SessionAuthenticationStrategy;
import org.springframework.security.web.authentication.www.BasicAuthenticationFilter;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.security.web.header.writers.CrossOriginOpenerPolicyHeaderWriter.CrossOriginOpenerPolicy;
import org.springframework.security.web.savedrequest.NullRequestCache;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.CampaignLoginFilter;
import se.eris.rrpg.remoterpg.security.CsrfCookieFilter;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.SignInClients;
import se.eris.rrpg.remoterpg.security.SignInPaths;
import se.eris.rrpg.remoterpg.security.SignIns;
import se.eris.rrpg.remoterpg.security.SignedInRequests;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.security.VisitsEnded;

import java.nio.charset.StandardCharsets;
import java.util.List;

@Slf4j
@Configuration
@EnableConfigurationProperties(RrpgAuthProperties.class)
class SecurityConfig {

    /**
     * Where a refused Google or Discord sign-in sends the browser: the home page, which then says the account is blocked
     * (its {@code denied} query parameter).
     */
    static final String SIGN_IN_REFUSED_URL = "/#/?denied";
    /**
     * Where a Google or Discord sign-in that is not what was asked for sends the browser, which stays signed in as it
     * was: the home page, which says why by the code after {@code refused=} ({@link SignIns#changesNothing}).
     */
    static final String SIGN_IN_NOT_AS_ASKED_URL = "/#/?refused=";

    /**
     * Where the app may load things from: only from itself, so that even text that got past the markdown sanitizer
     * could not run a script, load a remote image or post a form elsewhere. Styles may be inline (Angular adds
     * component styles that way); images may also be data: and blob: URLs (icons, uploaded previews, Pixi textures).
     * The app may not be framed. Signing in (Google, Discord, Telegram) is a navigation, which the policy does not
     * restrict.
     */
    static final String CONTENT_SECURITY_POLICY = String.join("; ",
            "default-src 'self'",
            "script-src 'self'",
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data: blob:",
            "font-src 'self' data:",
            "connect-src 'self'",
            "worker-src 'self' blob:",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
            "frame-ancestors 'none'");

    /**
     * The app's Cross-Origin-Opener-Policy: a page of another site that opens the app (with {@code window.open} or a
     * link with a target) gets no handle on it, so it cannot send the board elsewhere, and the app is never put in the
     * same group of windows as such a page, whose windows it could otherwise find by name (the help tab's). "Allow
     * popups" keeps the app's own handle on the tabs it opens: the help tab, which its Board button closes again, and
     * the calendar's tab, sent to Google once its address is known. Signing in (Google, Discord, Telegram) goes to the
     * other site and back in the same tab, which needs no handle on any window.
     */
    static final CrossOriginOpenerPolicy OPENER_POLICY = CrossOriginOpenerPolicy.SAME_ORIGIN_ALLOW_POPUPS;

    /**
     * The OAuth2 clients set up, Google's and Discord's, in place of Spring Boot's list of every configured one: a way
     * to sign in whose client id is still "unset" is not offered, and cannot be started either.
     */
    @Bean
    SignInClients signInClients(ObjectProvider<OAuth2ClientProperties> properties) {
        return SignInClients.of(properties.getIfAvailable());
    }

    @Bean
    @NonNull SecurityFilterChain securityFilterChain(HttpSecurity http, RrpgAuthProperties auth, SessionLogin logins,
                                                     UserAccess userAccess, SignIns signIns, SignInClients clients,
                                                     SignedInRequests signedInRequests,
                                                     VisitsEnded visitsEnded) {
        boolean gateHosting = auth.requireSignIn();
        // Google's and Discord's clients; Telegram signs in without one (see AuthController)
        boolean oauth2Clients = clients.any();

        http
                .authorizeHttpRequests(requests -> {
                    // A request answered with a future (one that waits for Discord) is dispatched again to write the
                    // answer, without the campaign login of the request (whose filter runs once): that request was
                    // authorized already, and nobody can send a dispatch of their own.
                    requests.dispatcherTypeMatchers(DispatcherType.ASYNC).permitAll();
                    if (gateHosting) {
                        // Only an approved signed-in user may create a game; joining stays open to everyone.
                        // Importing a campaign from an archive creates one too; an approved user needs no campaign
                        // of their own first (the /api/admin rule below would ask for one).
                        requests.requestMatchers(HttpMethod.POST, "/api/sessions", "/api/admin/sessions/import")
                                .hasRole(RrpgAuthProperties.HOST_ROLE);
                    } else {
                        requests.requestMatchers(HttpMethod.POST, "/api/sessions", "/api/admin/sessions/import")
                                .permitAll();
                    }
                    requests
                            .requestMatchers(HttpMethod.POST, "/api/sessions/join").permitAll()
                            // The campaign's name for an invite link, before joining; throttled like joining
                            .requestMatchers(HttpMethod.GET, "/api/sessions/invite").permitAll()
                            .requestMatchers(HttpMethod.GET, "/api/me/logins", "/api/me/trash").permitAll()
                            // A guest whose only campaign is in the trash has no login that lets them in; the handler
                            // asks for the browser's login to that campaign (see CampaignTrash)
                            .requestMatchers(HttpMethod.POST, "/api/me/logins/*/campaign/restore").permitAll()
                            .requestMatchers(HttpMethod.DELETE, "/api/me/logins/*/campaign/for-good").permitAll()
                            .requestMatchers(HttpMethod.GET, "/api/me/logins/*/campaign/trash-export").permitAll()
                            // Forgets a login that lets the browser in nowhere now too (to a campaign in the trash)
                            .requestMatchers(HttpMethod.POST, "/api/logout").permitAll()
                            // The home page's planned sessions, as its list of campaigns (empty without any)
                            .requestMatchers(HttpMethod.GET, "/api/me/schedules").permitAll()
                            // The notices of the home page and the board, asked for without cookies
                            .requestMatchers(HttpMethod.GET, "/api/notices").permitAll()
                            // What the pages' fields take, those of joining a campaign too
                            .requestMatchers(HttpMethod.GET, "/api/limits").permitAll()
                            // Calendar feeds are fetched by calendars, which sign in nowhere: the secret is the key
                            .requestMatchers(HttpMethod.GET, "/api/calendar.ics").permitAll()
                            .requestMatchers(SignInPaths.patterns()).permitAll()
                            .requestMatchers("/api/admin/users/**").hasRole(RrpgAuthProperties.ADMIN_ROLE)
                            // GMs manage their own campaign; admins every one, in a campaign or not
                            .requestMatchers("/api/admin/**").hasAnyRole("GM", RrpgAuthProperties.ADMIN_ROLE)
                            // The WebSocket is a campaign's: a sign-in without a campaign login opens none
                            .requestMatchers("/ws/**").hasAnyRole(Role.GM.name(), Role.PLAYER.name())
                            .requestMatchers("/api/**").authenticated()
                            .anyRequest().permitAll();
                })
                // The Angular app reads the XSRF-TOKEN cookie and echoes it in X-XSRF-TOKEN.
                .csrf(csrf -> csrf
                        .csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
                        .csrfTokenRequestHandler(new HeaderOnlyCsrfTokens()))
                .addFilterAfter(new CsrfCookieFilter(), BasicAuthenticationFilter.class)
                // Each request is the campaign login its tab names; see SessionLogin.
                .addFilterAfter(new CampaignLoginFilter(logins, userAccess, signedInRequests, visitsEnded),
                        BasicAuthenticationFilter.class)
                .exceptionHandling(ex -> ex
                        .authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED))
                        .accessDeniedHandler(FORBIDDEN))
                // A sign-in moves the browser to a new session, kept as long as a login (see
                // RENEW_ID_AT_SIGN_IN)
                .sessionManagement(session -> session.withObjectPostProcessor(RENEW_ID_AT_SIGN_IN))
                // Nothing is kept to go back to after signing in (it goes to the start page), and keeping a request
                // would read all its parameters, a file upload's whole body among them.
                .requestCache(cache -> cache.requestCache(new NullRequestCache()))
                // POST /api/logout (SessionController) logs out only the tab's campaign.
                .logout(AbstractHttpConfigurer::disable)
                .headers(headers -> headers
                        .contentSecurityPolicy(csp -> csp.policyDirectives(CONTENT_SECURITY_POLICY))
                        .crossOriginOpenerPolicy(coop -> coop.policy(OPENER_POLICY)));

        if (gateHosting && oauth2Clients) {
            http.oauth2Login(oauth -> oauth
                    .userInfoEndpoint(info -> info
                            .oidcUserService(signIns.google(new OidcUserService()))
                            .userService(signIns.plainOAuth2(new DefaultOAuth2UserService())))
                    .defaultSuccessUrl("/", true)
                    .failureHandler(SIGN_IN_REFUSED));
            http.addFilterBefore(new ReadableParameters(), OAuth2AuthorizationRequestRedirectFilter.class);
        } else if (gateHosting) {
            // Fail-safe: hosting is gated but neither Google nor Discord is set up, so only Telegram can sign in. It
            // gives no email, so no superadmin is recognized, and nobody can approve anyone.
            log.warn("rrpg.auth.require-sign-in is true but no OAuth2 client is configured; "
                    + "only Telegram can sign in, if it is set up, and no superadmin can. Set the Google or Discord "
                    + "client-id/secret (prod profile), or both, to sign in with them.");
        }
        return http.build();
    }

    /**
     * Moves the browser to a new session at a Google or Discord sign-in, as at Telegram's, kept as long as a login
     * (see {@link SessionLogin#prepareForSignIn}). It takes the place of Spring Security's own, which gives a new id at
     * every sign-in, where Spring Security makes that; set so, rather than as the session management's own
     * strategy, as that would add a filter reading the session for every request, the app's files too.
     */
    static final ObjectPostProcessor<SessionAuthenticationStrategy> RENEW_ID_AT_SIGN_IN =
            new ObjectPostProcessor<>() {
                @Override
                @SuppressWarnings("unchecked")
                public <O extends SessionAuthenticationStrategy> O postProcess(O strategy) {
                    if (!(strategy instanceof ChangeSessionIdAuthenticationStrategy)) {
                        return strategy;
                    }
                    SessionAuthenticationStrategy renew = (_, request, _) -> SessionLogin.prepareForSignIn(request);
                    return (O) renew;
                }
            };

    /**
     * Sends a refused Google or Discord sign-in (a blocked user's) to the home page, which says so
     * ({@link #SIGN_IN_REFUSED_URL}): in the hash route, as a query of the app's own, since before the hash the app's
     * first navigation would drop it. Nothing of it is kept in the session, where Spring Security's own handler keeps
     * the refusal, an exception with its stack trace, that nothing reads. One that is not what was asked for goes there
     * too, with its reason ({@link #SIGN_IN_NOT_AS_ASKED_URL}).
     */
    static final AuthenticationFailureHandler SIGN_IN_REFUSED = (request, response, refusal) -> {
        new DefaultRedirectStrategy().sendRedirect(request, response,
                refusal instanceof OAuth2AuthenticationException refused && SignIns.changesNothing(refused)
                        ? SIGN_IN_NOT_AS_ASKED_URL + refused.getError().getErrorCode()
                        : SIGN_IN_REFUSED_URL);
    };

    /**
     * Answers 403 Forbidden for a request Spring Security refuses (no CSRF token, or a role the route does not let
     * through) at once, with the API's kind of body, rather than as an error: the error page is dispatched through
     * Spring again, which would parse a file upload's whole body before answering.
     */
    static final AccessDeniedHandler FORBIDDEN = (_, response, _) -> {
        response.setStatus(HttpStatus.FORBIDDEN.value());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8);
        response.getWriter().write("{\"status\":403,\"message\":\"Forbidden\"}");
    };

    /**
     * Reads the CSRF token from its header only (the app always sends it), never from a request parameter: that
     * would be read from the body, which for a file upload means parsing all of it before the request is let through
     * or refused.
     */
    static final class HeaderOnlyCsrfTokens extends CsrfTokenRequestAttributeHandler {

        @Override
        public String resolveCsrfTokenValue(HttpServletRequest request, CsrfToken token) {
            return request.getHeader(token.getHeaderName());
        }
    }
}
