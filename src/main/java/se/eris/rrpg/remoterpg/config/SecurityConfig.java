package se.eris.rrpg.remoterpg.config;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserRequest;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserService;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.client.userinfo.DefaultOAuth2UserService;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserRequest;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserService;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.web.authentication.www.BasicAuthenticationFilter;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.security.CampaignLoginFilter;
import se.eris.rrpg.remoterpg.security.CsrfCookieFilter;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.SignInLinking;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.Users;

import java.util.UUID;

@Slf4j
@Configuration
@EnableConfigurationProperties(RrpgAuthProperties.class)
class SecurityConfig {

    /**
     * Where the app may load things from: only from itself, so that even text that got past the markdown sanitiser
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

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http, RrpgAuthProperties auth, SessionLogin logins,
                                            UserAccess userAccess, SignInLinking linking, Users users,
                                            ObjectProvider<ClientRegistrationRepository> clientRegistrations) {
        boolean gateHosting = auth.requireSignIn();
        // Google's and Discord's clients; Telegram signs in without one (see AuthController)
        boolean oauth2Clients = clientRegistrations.getIfAvailable() != null;

        http
                .authorizeHttpRequests(requests -> {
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
                            .requestMatchers(HttpMethod.GET, "/api/sessions/invite/*").permitAll()
                            .requestMatchers(HttpMethod.GET, "/api/me/logins").permitAll()
                            .requestMatchers("/api/auth/**", "/oauth2/**", "/login/**").permitAll()
                            .requestMatchers("/api/admin/users/**").hasRole(RrpgAuthProperties.ADMIN_ROLE)
                            // GMs manage their own campaign; admins every one, in a campaign or not
                            .requestMatchers("/api/admin/**").hasAnyRole("GM", RrpgAuthProperties.ADMIN_ROLE)
                            .requestMatchers("/api/**", "/ws/**").authenticated()
                            .anyRequest().permitAll();
                })
                // The Angular app reads the XSRF-TOKEN cookie and echoes it in X-XSRF-TOKEN.
                .csrf(csrf -> csrf
                        .csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
                        .csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler()))
                .addFilterAfter(new CsrfCookieFilter(), BasicAuthenticationFilter.class)
                // Each request is the campaign login its tab names; see SessionLogin.
                .addFilterAfter(new CampaignLoginFilter(logins, userAccess), BasicAuthenticationFilter.class)
                .exceptionHandling(ex -> ex.authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)))
                // POST /api/logout (SessionController) logs out only the tab's campaign.
                .logout(AbstractHttpConfigurer::disable)
                .headers(headers -> headers.contentSecurityPolicy(
                        csp -> csp.policyDirectives(CONTENT_SECURITY_POLICY)));

        if (gateHosting && oauth2Clients) {
            http.oauth2Login(oauth -> oauth
                    .userInfoEndpoint(info -> info
                            .oidcUserService(oidcUserService(users, linking))
                            .userService(oauth2UserService(users, linking)))
                    .defaultSuccessUrl("/", true)
                    .failureUrl("/?denied"));
        } else if (gateHosting) {
            // Fail-safe: hosting is gated but neither Google nor Discord is set up, so only Telegram can sign in.
            log.warn("rrpg.auth.require-sign-in is true but no OAuth2 client is configured; "
                    + "only Telegram can sign in, if it is set up. Set the Google or Discord client-id/secret "
                    + "(prod profile) to sign in with them.");
        }
        return http.build();
    }

    /**
     * Loads the Google user and records the sign-in (a new user starts as pending; see AccessControl.md). Only a
     * blocked user is turned away. The roles are not kept with the sign-in: {@link CampaignLoginFilter} works them
     * out on every request, so approving or blocking takes effect at once.
     */
    private OAuth2UserService<OidcUserRequest, OidcUser> oidcUserService(Users users, SignInLinking linking) {
        OidcUserService delegate = new OidcUserService();
        return request -> {
            OidcUser user = delegate.loadUser(request);
            refuseBlocked(users.signedIn(UserAccess.accountOf(SignInProvider.GOOGLE, user), signedInUser(linking)));
            return user;
        };
    }

    /**
     * Loads the user of a plain OAuth2 sign-in (not OpenID Connect: Discord's) and records the sign-in, as for Google,
     * under the provider its client is registered for: Discord gives the account's id, email, whether Discord verified
     * it, and its names.
     */
    private OAuth2UserService<OAuth2UserRequest, OAuth2User> oauth2UserService(Users users, SignInLinking linking) {
        DefaultOAuth2UserService delegate = new DefaultOAuth2UserService();
        return request -> {
            SignInProvider provider = providerOf(request.getClientRegistration().getRegistrationId());
            OAuth2User user = delegate.loadUser(request);
            refuseBlocked(users.signedIn(UserAccess.accountOf(provider, user), signedInUser(linking)));
            return user;
        };
    }

    /** The provider of an OAuth2 client's registration id; a client of no provider the app knows signs nobody in. */
    static SignInProvider providerOf(String registrationId) {
        return SignInProvider.ofRegistration(registrationId).orElseThrow(() -> new OAuth2AuthenticationException(
                new OAuth2Error("unknown_provider"), "Signing in with " + registrationId + " is not set up"));
    }

    /**
     * The user signed in on the browser that is signing in now, when they asked for this sign-in to become another way
     * to sign in to their account (see {@link SignInLinking}); null otherwise, when it is an account of its own.
     */
    private static UUID signedInUser(SignInLinking linking) {
        return RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attributes
                ? linking.target(attributes.getRequest()).orElse(null)
                : null;
    }

    private static void refuseBlocked(Users.ServerRole role) {
        if (role == Users.ServerRole.BLOCKED) {
            throw new OAuth2AuthenticationException(new OAuth2Error("blocked"), "This account is blocked");
        }
    }
}
