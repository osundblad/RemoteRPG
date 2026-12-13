package se.eris.rrpg.remoterpg.service;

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
     * @param userId the signed-in user it is; null for a guest
     */
    public record Member(UUID participantId, UUID sessionId, Role role, UUID userId, String name) {
        public boolean gm() {
            return role == Role.GM;
        }
    }

    /** The place with the participant id, when it is the browser's or the user's: 404 for any other. */
    public Member of(List<ParticipantPrincipal> logins, UUID userId, UUID participantId) {
        Participant participant = participants.findCommitted(Set.of(participantId)).get(participantId);
        boolean mine = participant != null && (logins.stream().anyMatch(login ->
                login.participantId().equals(participantId) && login.sessionId().equals(participant.getSessionId()))
                || userId != null && userId.equals(participant.getUserId()));
        if (!mine) {
            throw Errors.notFound("Not your campaign");
        }
        return member(participant);
    }

    /** Every place of the browser's logins and the user's, each once. */
    public List<Member> all(List<ParticipantPrincipal> logins, UUID userId) {
        Map<UUID, Member> found = new LinkedHashMap<>();
        Map<UUID, Participant> logged = participants.findCommitted(
                logins.stream().map(ParticipantPrincipal::participantId).toList());
        logins.forEach(login -> {
            Participant participant = logged.get(login.participantId());
            if (participant != null && participant.getSessionId().equals(login.sessionId())) {
                found.putIfAbsent(participant.getId(), member(participant));
            }
        });
        if (userId != null) {
            participants.findByUserIdOrderByCreatedAtDesc(userId)
                    .forEach(participant -> found.putIfAbsent(participant.getId(), member(participant)));
        }
        return List.copyOf(found.values());
    }

    private static Member member(Participant participant) {
        return new Member(participant.getId(), participant.getSessionId(), participant.getRole(),
                participant.getUserId(), participant.getDisplayName());
    }
}
