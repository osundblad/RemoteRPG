package se.eris.rrpg.remoterpg.config;

import org.jspecify.annotations.Nullable;
import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.List;

/**
 * Who may do what on the server (see AccessControl.md). When {@link #requireSignIn()} is on, people sign in (with
 * Google, Discord or Telegram) to run games and own them; the {@link #superadmins()} are named here, in configuration,
 * so that nobody can lock them out through the database. Off by default, so development and tests need no sign-in
 * set up.
 */
@ConfigurationProperties(prefix = "rrpg.auth")
public record RrpgAuthProperties(boolean requireSignIn, List<String> superadmins) {

    /** The authority of a user who may create campaigns (an approved user); {@code POST /api/sessions} requires it. */
    public static final String HOST_ROLE = "GM_ALLOWED";
    /** The authority of an admin or superadmin: they administer every campaign and the users. */
    public static final String ADMIN_ROLE = "ADMIN";
    /** The authority of a superadmin, named in configuration. */
    public static final String SUPERADMIN_ROLE = "SUPERADMIN";

    public RrpgAuthProperties {
        superadmins = superadmins == null ? List.of()
                : superadmins.stream().filter(email -> !email.isBlank() && !key(email).isEmpty()).toList();
    }

    /** True when the email is the first superadmin's: they own the campaigns from before user accounts. */
    public boolean isFirstSuperadmin(@Nullable String email) {
        return email != null && !superadmins.isEmpty() && key(superadmins.getFirst()).equals(key(email));
    }

    /** True when the email is a superadmin's (compared by its {@link #key}). */
    public boolean isSuperadmin(@Nullable String email) {
        if (email == null) {
            return false;
        }
        String key = key(email);
        return superadmins.stream().anyMatch(admin -> key(admin).equals(key));
    }

    /**
     * The email as it is compared and kept: trimmed, and A to Z in lower case. Other letters stay as they are.
     */
    public static String key(String email) {
        StringBuilder key = new StringBuilder(email.trim());
        for (int i = 0; i < key.length(); i++) {
            char c = key.charAt(i);
            if (c >= 'A' && c <= 'Z') {
                key.setCharAt(i, (char) (c + ('a' - 'A')));
            }
        }
        return key.toString();
    }
}
