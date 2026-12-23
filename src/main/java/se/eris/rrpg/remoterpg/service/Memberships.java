package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * The places in campaigns that a browser may act as from outside them, as the home page lists them: those it is logged
 * in to, and those of the user signed in (from any device). Read as committed, without reading the campaigns into
 * memory; the role is the participant's as stored, not as the login remembers it.
 */
@Component
public class Memberships {

    private final ParticipantRepository participants;

    public Memberships(ParticipantRepository participants) {
        this.participants = participants;
    }

    /**
     * A place in a campaign.
     *
     * @param userId the signed-in user, when the place is theirs; null for a guest's, and for one of a user that the
     *               browser reaches with a campaign login only (it then acts as a guest's: a campaign login of a user's
     *               place reaches none of their other campaigns, nor their calendar of all of them)
     */
    public record Member(UUID participantId, UUID sessionId, Role role, UUID userId, String name) {
        public boolean gm() {
            return role == Role.GM;
        }

        /**
         * Whether they may delete the campaign and download it from the home page (see AccessControl.md): its owner,
         * signed in, or any GM of a campaign nobody owns ({@code ownerUserId} null).
         */
        public boolean mayDelete(@Nullable UUID ownerUserId) {
            return gm() && (ownerUserId == null || ownerUserId.equals(userId));
        }
    }

    /** The place with the participant id, when it is the browser's or the user's: 404 for any other. */
    public @NonNull Member of(List<ParticipantPrincipal> logins, @Nullable UUID userId, UUID participantId) {
        Participant participant = participants.findCommitted(Set.of(participantId)).get(participantId);
        boolean mine = participant != null && (logins.stream().anyMatch(login ->
                login.participantId().equals(participantId) && login.sessionId().equals(participant.getSessionId()))
                || userId != null && userId.equals(participant.getUserId()));
        if (!mine) {
            throw Errors.notFound("Not your campaign");
        }
        return member(participant, userId);
    }

    /** Every place of the browser's logins and the user's, each once. */
    public @NonNull List<Member> all(List<ParticipantPrincipal> logins, @Nullable UUID userId) {
        Map<UUID, Member> found = new LinkedHashMap<>();
        Map<UUID, Participant> logged = participants.findCommitted(
                logins.stream().map(ParticipantPrincipal::participantId).toList());
        logins.forEach(login -> {
            Participant participant = logged.get(login.participantId());
            if (participant != null && participant.getSessionId().equals(login.sessionId())) {
                found.putIfAbsent(participant.getId(), member(participant, userId));
            }
        });
        if (userId != null) {
            participants.findByUserIdOrderByCreatedAtDesc(userId)
                    .forEach(participant -> found.putIfAbsent(participant.getId(), member(participant, userId)));
        }
        return List.copyOf(found.values());
    }

    /** The place as the browser signed in as the user ({@code null} for none) acts as it. */
    static @NonNull Member member(Participant participant, @Nullable UUID signedIn) {
        UUID theirs = signedIn != null && signedIn.equals(participant.getUserId()) ? signedIn : null;
        return new Member(participant.getId(), participant.getSessionId(), participant.getRole(), theirs,
                participant.getDisplayName());
    }
}
