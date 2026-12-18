package se.eris.rrpg.remoterpg.security;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.boot.security.oauth2.client.autoconfigure.OAuth2ClientProperties;
import org.springframework.boot.security.oauth2.client.autoconfigure.OAuth2ClientPropertiesMapper;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import se.eris.rrpg.remoterpg.domain.SignInProvider;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * The OAuth2 clients this server has set up, Google's and Discord's: those of the configured registrations whose client
 * id is set. Either one, or both, can be the sign-in gate's (see AccessControl.md); Telegram signs in without a client.
 * A registration still {@link #UNSET} is left out altogether, so nobody is sent off to sign in with a client the
 * provider does not know.
 */
public final class SignInClients implements ClientRegistrationRepository {

    /** A client id while that way to sign in is not set up: Spring needs one, but nobody can sign in with it. */
    public static final String UNSET = "unset";

    private final Map<String, ClientRegistration> registrations;

    /** The clients of {@code registrations} (by registration id) that are set up. */
    public SignInClients(Map<String, ClientRegistration> registrations) {
        this.registrations = registrations.entrySet().stream()
                // A registration cannot have a blank client id (Spring refuses it): "unset" is how one is left out
                .filter(entry -> !UNSET.equals(entry.getValue().getClientId()))
                .collect(Collectors.toUnmodifiableMap(Map.Entry::getKey, Map.Entry::getValue));
    }

    /** The clients set up in the Spring Boot properties, none when there are no properties. */
    public static @NonNull SignInClients of(@Nullable OAuth2ClientProperties properties) {
        return new SignInClients(properties == null
                ? Map.of()
                : new OAuth2ClientPropertiesMapper(properties).asClientRegistrations());
    }

    @Override
    public ClientRegistration findByRegistrationId(String registrationId) {
        return registrations.get(registrationId);
    }

    /** Whether any client is set up, so the OAuth2 sign-in is offered at all. */
    public boolean any() {
        return !registrations.isEmpty();
    }

    /** The ways to sign in these clients give, in the order the home page offers them. */
    public @NonNull List<SignInProvider> providers() {
        return Arrays.stream(SignInProvider.values())
                .filter(provider -> registrations.containsKey(provider.registrationId()))
                .toList();
    }
}
