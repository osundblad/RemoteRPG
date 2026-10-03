package se.eris.rrpg.remoterpg.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.List;

/**
 * Who may host (run) a game. When {@link #requireGoogleLogin()} is on, creating a session requires a Google
 * sign-in whose email is in {@link #gmAllowlist()}. Off by default, so development and tests need no Google setup.
 */
@ConfigurationProperties(prefix = "rrpg.auth")
public record RrpgAuthProperties(boolean requireGoogleLogin, List<String> gmAllowlist) {

    public RrpgAuthProperties {
        gmAllowlist = gmAllowlist == null ? List.of() : gmAllowlist;
    }

    /** True when the given email is on the allowlist (case-insensitive, trimmed). */
    public boolean allows(String email) {
        if (email == null) {
            return false;
        }
        String normalized = email.trim();
        return gmAllowlist.stream().anyMatch(allowed -> allowed.trim().equalsIgnoreCase(normalized));
    }

    /** The authority granted to an allowlisted host; {@code POST /api/sessions} requires it. */
    public static final String HOST_ROLE = "GM_ALLOWED";
}
