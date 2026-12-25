package se.eris.rrpg.remoterpg.security;

import org.jspecify.annotations.NonNull;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.Session;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.UserIdentity;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

/**
 * The browsers' sign-ins, as the HTTP sessions keep them (Spring Session, in the database, indexed by the name of the
 * sign-in: the provider's id for the account). Ending them signs those browsers out of the account and of every
 * campaign they are logged in to, as signing out does: for an account that is deleted or blocked.
 */
@Component
public class SignInSessions {

    private final FindByIndexNameSessionRepository<? extends Session> sessions;
    private final SignedInRequests signedInRequests;

    public SignInSessions(FindByIndexNameSessionRepository<? extends Session> sessions,
                          SignedInRequests signedInRequests) {
        this.sessions = sessions;
        this.signedInRequests = signedInRequests;
    }

    /**
     * Ends every HTTP session signed in with one of these ways to sign in, on any browser. A session of the same
     * provider's id at another provider (a Discord and a Telegram account may share a number) is left alone.
     * Returns the sessions ended.
     */
    public @NonNull List<Ended> endAll(Collection<UserIdentity> identities) {
        return identities.stream()
                .flatMap(identity -> sessions.findByPrincipalName(identity.getSubject()).entrySet().stream()
                        .filter(session -> isOf(session.getValue(), identity))
                        .map(session -> {
                            List<UUID> participantIds = SessionLogin.participantsIn(session.getValue());
                            sessions.deleteById(session.getKey());
                            signedInRequests.ended(session.getKey());
                            return new Ended(session.getKey(), participantIds);
                        }))
                .toList();
    }

    /** A session ended: its id, and the participants of the campaign logins it held. */
    public record Ended(String sessionId, List<UUID> participantIds) {
    }

    /** Whether the session is signed in with this way to sign in. */
    private static boolean isOf(Session session, UserIdentity identity) {
        Object stored = session.getAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY);
        return stored instanceof SecurityContext context
                && context.getAuthentication() instanceof OAuth2AuthenticationToken token
                && identity.getProvider().registrationId().equals(token.getAuthorizedClientRegistrationId())
                && identity.getSubject().equals(token.getName());
    }
}
