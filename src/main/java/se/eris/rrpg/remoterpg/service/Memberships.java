package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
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
     * @param own    whether it is the caller's own place: the signed-in user's, or a guest's; not that of a user who is
     *               not signed in on the browser, nor one a superadmin switched to
     * @param visiting whether a superadmin switched to it ({@link ParticipantPrincipal#visiting})
     * @param joinedAt when the place was made (joining, or creating the campaign); null when not known
     */
    public record Member(UUID participantId, UUID sessionId, Role role, UUID userId, String name, boolean own,
                         boolean visiting, @Nullable Instant joinedAt) {

        /** A guest's place, or one of a user who is signed in ({@code userId}), made at a time not known. */
        public Member(UUID participantId, UUID sessionId, Role role, UUID userId, String name) {
            this(participantId, sessionId, role, userId, name, true, false, null);
        }

        public boolean gm() {
            return role == Role.GM;
        }

        /**
         * Whether they may rename the campaign from the home page: any GM of it, as on the board. A superadmin who
         * switched to the place renames it as an admin, on the All campaigns page, or on the board.
         */
        public boolean mayRename() {
            return gm() && !visiting;
        }

        /**
         * Whether they may delete the campaign and download it from the home page (see AccessControl.md): its owner,
         * signed in, or any GM where {@code gmsOwn} ({@link se.eris.rrpg.remoterpg.security.Authorization#gmsOwn}).
         * An owner deletes it only while approved, which is asked besides ({@link Users#requireApprovedOwner}).
         * A superadmin who switched to the place deletes the campaign as an admin, on the All campaigns page.
         */
        public boolean mayDelete(@Nullable UUID ownerUserId, boolean gmsOwn) {
            return gm() && !visiting && (gmsOwn || ownerUserId != null && ownerUserId.equals(userId));
        }

        /**
         * Whether the campaign is offered to them and they may answer: signed in as themselves, a GM of it, and not a
         * superadmin on a visit in their place.
         */
        public boolean isOffered(GameSession campaign) {
            return gm() && !visiting && userId != null && userId.equals(campaign.getOfferedToUserId());
        }
    }

    /** The place with the participant id, when it is the browser's or the user's: 404 for any other. */
    public @NonNull Member of(List<ParticipantPrincipal> logins, @Nullable UUID userId, UUID participantId) {
        return of(logins, userId, participants.findCommitted(Set.of(participantId)).get(participantId));
    }

    /** {@link #of}, of a campaign in the trash; {@code logins} are the browser's of such campaigns. */
    public @NonNull Member inTrash(List<ParticipantPrincipal> logins, @Nullable UUID userId, UUID participantId) {
        return of(logins, userId, participants.findCommittedInTrash(Set.of(participantId)).get(participantId));
    }

    private static @NonNull Member of(List<ParticipantPrincipal> logins, @Nullable UUID userId,
                                      @Nullable Participant participant) {
        Optional<ParticipantPrincipal> logged = participant == null ? Optional.empty() : logins.stream()
                .filter(login -> login.participantId().equals(participant.getId())
                        && login.sessionId().equals(participant.getSessionId()))
                .findFirst();
        if (participant == null
                || logged.isEmpty() && (userId == null || !userId.equals(participant.getUserId()))) {
            throw Errors.notFound("Not your campaign");
        }
        return member(participant, userId, logged.map(ParticipantPrincipal::visiting).orElse(false));
    }

    /** Every place of the browser's logins and the user's, each once. */
    public @NonNull List<Member> all(List<ParticipantPrincipal> logins, @Nullable UUID userId) {
        return all(logins, userId, participants.findCommitted(ids(logins)),
                userId == null ? List.of() : participants.findByUserIdOrderByCreatedAtDesc(userId));
    }

    /** {@link #all}, of the campaigns in the trash; {@code logins} are the browser's of such campaigns. */
    public @NonNull List<Member> allInTrash(List<ParticipantPrincipal> logins, @Nullable UUID userId) {
        return all(logins, userId, participants.findCommittedInTrash(ids(logins)),
                userId == null ? List.of() : participants.findInTrashByUserId(userId));
    }

    private static List<UUID> ids(List<ParticipantPrincipal> logins) {
        return logins.stream().map(ParticipantPrincipal::participantId).toList();
    }

    private static List<Member> all(List<ParticipantPrincipal> logins, @Nullable UUID userId,
                                    Map<UUID, Participant> logged, List<Participant> theirs) {
        Map<UUID, Member> found = new LinkedHashMap<>();
        logins.forEach(login -> {
            Participant participant = logged.get(login.participantId());
            if (participant != null && participant.getSessionId().equals(login.sessionId())) {
                found.putIfAbsent(participant.getId(), member(participant, userId, login.visiting()));
            }
        });
        theirs.forEach(participant -> found.putIfAbsent(participant.getId(),
                member(participant, userId, false)));
        return List.copyOf(found.values());
    }

    /**
     * Whether the member may leave the campaign from the home page: anyone but its owner, whose place is their own
     * ({@link Member#own}). A browser that is only logged in to a user's place cannot give it up for them.
     */
    static boolean mayLeave(GameSession campaign, Participant participant, Member member) {
        return !campaign.isOwnedBy(participant) && member.own();
    }

    /**
     * The place as the browser signed in as the user ({@code null} for none) acts as it; {@code visiting}: as its login
     * says, a superadmin's switch to it (which a place of their own never is).
     */
    static @NonNull Member member(Participant participant, @Nullable UUID signedIn, boolean visiting) {
        UUID theirs = signedIn != null && signedIn.equals(participant.getUserId()) ? signedIn : null;
        boolean visitor = visiting && theirs == null;
        return new Member(participant.getId(), participant.getSessionId(), participant.getRole(), theirs,
                participant.getDisplayName(), !visitor && (theirs != null || participant.getUserId() == null),
                visitor, participant.getCreatedAt());
    }
}
