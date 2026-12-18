package se.eris.rrpg.remoterpg.security;

import org.jspecify.annotations.NonNull;

import java.util.List;

/**
 * The paths of signing in: the app's own ({@code /api/auth/}: the status, Telegram, linking, signing out) and Spring
 * Security's OAuth2 login ({@code /oauth2/}, {@code /login/}). They are open to everybody, and no campaign login is
 * read for them (see {@link CampaignLoginFilter}).
 */
public final class SignInPaths {

    /** What each of the paths starts with. */
    private static final List<String> PREFIXES = List.of("/api/auth/", "/oauth2/", "/login/");

    private SignInPaths() {
    }

    /** The paths as Spring Security's request matchers write them, each with everything under it. */
    public static String @NonNull [] patterns() {
        return PREFIXES.stream().map(prefix -> prefix + "**").toArray(String[]::new);
    }

    /** Whether the path (without the context path) is one of them. */
    public static boolean contains(String path) {
        return PREFIXES.stream().anyMatch(path::startsWith);
    }
}
