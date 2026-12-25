package se.eris.rrpg.remoterpg.web;

import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.dto.RemovedSignIn;
import se.eris.rrpg.remoterpg.security.RemovedSignIns;
import se.eris.rrpg.remoterpg.security.SignInSessions;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.util.List;

/**
 * What follows the removal of a way to sign in ({@link se.eris.rrpg.remoterpg.service.SignInWays}), once it is
 * committed: the browsers signed in with it are signed out at once, of their campaigns too, and their boards close.
 * Campaign logins made with it that this does not reach (on a browser signed in as somebody else by now) count no more
 * either: see {@link se.eris.rrpg.remoterpg.security.UserAccess.KeptWith#way}.
 */
@Component
public class SignInRemoval {

    private final SignInSessions signIns;
    private final RemovedSignIns removedSignIns;
    private final ParticipantSockets sockets;

    public SignInRemoval(SignInSessions signIns, RemovedSignIns removedSignIns, ParticipantSockets sockets) {
        this.signIns = signIns;
        this.removedSignIns = removedSignIns;
        this.sockets = sockets;
    }

    /** Signs out the browsers signed in with the way to sign in just removed, by an admin or by its user. */
    public void removed(UserIdentity way, boolean byAdmin) {
        RemovedSignIn why = new RemovedSignIn(way.getProvider(), byAdmin);
        try {
            signIns.endAll(List.of(way)).forEach(ended -> {
                removedSignIns.ended(ended.sessionId(), why);
                // A guest's place too, which the browser was logged in to: signing out ends those
                ended.participantIds().forEach(id -> sockets.close(id, ParticipantSockets.ROLE_CHANGED));
            });
        } finally {
            // Also when the sessions could not be ended: the logins made with it count no more
            sockets.closeWay(way.getId());
        }
    }
}
