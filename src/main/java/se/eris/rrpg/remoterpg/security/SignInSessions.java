package se.eris.rrpg.remoterpg.security;

import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.Session;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.store.DatabaseAway;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Consumer;

/**
 * The browsers' sign-ins, as the HTTP sessions keep them (Spring Session, in the database, indexed by the name of the
 * sign-in: the provider's id for the account). Ending them signs those browsers out of the account and of every
 * campaign they are logged in to, as signing out does: for an account that is deleted or blocked.
 */
@Slf4j
@Component
public class SignInSessions {

    private final FindByIndexNameSessionRepository<? extends Session> sessions;
    private final SignedInRequests signedInRequests;
    private final ParticipantSockets sockets;

    public SignInSessions(FindByIndexNameSessionRepository<? extends Session> sessions,
                          SignedInRequests signedInRequests, ParticipantSockets sockets) {
        this.sessions = sessions;
        this.signedInRequests = signedInRequests;
        this.sockets = sockets;
    }

    /** Ends every HTTP session signed in with one of these ways to sign in: {@link #endAll(Collection, Consumer)}. */
    public void endAll(Collection<UserIdentity> identities) {
        endAll(identities, _ -> {
        });
    }

    /**
     * Ends every HTTP session signed in with one of these ways to sign in, on any browser, and then closes the board
     * connections opened with them, a guest's place's too; {@code ended} is given the id of each before they close. A
     * session of the same provider's id at another provider (a Discord and a Telegram account may share a number) is
     * left alone. Kept in memory, they have all ended before the database is asked to delete them
     * ({@link KeptSessionRepository#endHere}), so the connections wait for none of that. One that cannot be deleted
     * keeps none of the others: its connections close too, its requests under way are refused as if it had ended (those
     * of the next two minutes too: see {@link SignedInRequests}), and the first failure is thrown once all is done;
     * its row is deleted later ({@link #deleteLeft}).
     */
    public void endAll(Collection<UserIdentity> identities, Consumer<String> ended) {
        List<RuntimeException> failures = new ArrayList<>();
        Set<String> all = new LinkedHashSet<>();
        for (UserIdentity identity : identities) {
            attempt(failures, () -> sessions.findByPrincipalName(identity.getSubject()).forEach((id, session) -> {
                if (isOf(session, identity)) {
                    all.add(id);
                }
            }));
        }
        KeptSessionRepository<?> kept = sessions instanceof KeptSessionRepository<?> inMemory ? inMemory : null;
        if (kept != null) {
            kept.endHere(all);
        } else {
            all.forEach(id -> attempt(failures, () -> sessions.deleteById(id)));
        }
        all.forEach(id -> {
            signedInRequests.ended(id);
            ended.accept(id);
        });
        // Once the sessions have ended, so that one opening at that moment is refused
        all.forEach(sockets::closeBrowser);
        if (kept != null) {
            attempt(failures, () -> kept.deleteEnded(all));
        }
        if (!failures.isEmpty()) {
            RuntimeException first = failures.getFirst();
            failures.stream().skip(1).filter(failure -> failure != first).forEach(first::addSuppressed);
            throw first;
        }
    }

    /** Deletes the sessions that ended while the database failed, once it can. */
    @Scheduled(fixedDelay = 30_000)
    public void deleteLeft() {
        if (sessions instanceof KeptSessionRepository<?> kept) {
            try {
                kept.deleteEnded();
            } catch (RuntimeException e) {
                if (DatabaseAway.gaveNoConnection(e)) {
                    log.debug("Sessions that have ended could not be deleted yet", e);
                } else {
                    log.warn("Sessions that have ended could not be deleted, and would be back after a restart", e);
                }
            }
        }
    }

    private static void attempt(List<RuntimeException> failures, Runnable what) {
        try {
            what.run();
        } catch (RuntimeException e) {
            failures.add(e);
        }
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
