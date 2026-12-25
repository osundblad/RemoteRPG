package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;

import java.util.Locale;
import java.util.Optional;

/** A way to sign in (see AccessControl.md). */
public enum SignInProvider {
    GOOGLE,
    DISCORD,
    TELEGRAM;

    /** The provider of a Spring OAuth2 client registration id ("google", "discord", "telegram"). */
    public static @NonNull Optional<SignInProvider> ofRegistration(String registrationId) {
        try {
            return Optional.of(valueOf(registrationId.toUpperCase(Locale.ROOT)));
        } catch (IllegalArgumentException | NullPointerException unknown) {
            return Optional.empty();
        }
    }

    /** The Spring OAuth2 client registration id of the provider. */
    public @NonNull String registrationId() {
        return name().toLowerCase(Locale.ROOT);
    }

    /** The provider's name as people know it: "Google". */
    public @NonNull String label() {
        return name().charAt(0) + name().substring(1).toLowerCase(Locale.ROOT);
    }
}
