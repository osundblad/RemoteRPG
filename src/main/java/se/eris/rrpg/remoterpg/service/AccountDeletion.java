package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.GeneratorProject;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.dto.AccountDeletionPreview;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.SignInSessions;
import se.eris.rrpg.remoterpg.service.CampaignMembers.CampaignEvent;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.stream.Collectors;

/**
 * Deletes a user's account and what belongs to it (see AccessControl.md): the user themselves from the home page, or
 * an admin from the Users page ({@link Users#requireMayDelete}). Every browser signed in to it is signed out; the
 * campaigns they own are deleted, with everybody in them cut off; they leave the other campaigns they are in, as a
 * removed player does (their characters become the GMs'); their table projects are deleted; and last the user, with
 * their ways to sign in. Signing in again later makes a new account, waiting for approval.
 * <p>
 * The play state is changed one campaign at a time, each in its turn and a transaction of its own, so nothing is left
 * half done in one campaign. When a step fails, what was done stays done, and deleting again finishes the rest.
 */
@Service
public class AccountDeletion {

    private final Users users;
    private final GameSessionRepository campaigns;
    private final ParticipantRepository participants;
    private final SessionService sessions;
    private final CampaignMembers members;
    private final GeneratorService generator;
    private final CharacterSheets sheets;
    private final SignInSessions signIns;
    private final PlayState state;

    public AccountDeletion(Users users, GameSessionRepository campaigns, ParticipantRepository participants,
                           SessionService sessions, CampaignMembers members, GeneratorService generator,
                           CharacterSheets sheets, SignInSessions signIns, PlayState state) {
        this.users = users;
        this.campaigns = campaigns;
        this.participants = participants;
        this.sessions = sessions;
        this.members = members;
        this.generator = generator;
        this.sheets = sheets;
        this.signIns = signIns;
        this.state = state;
    }

    /**
     * What deleting the account would take with it, as committed, for the actor who may delete it ({@code own}: their
     * own, on the home page; else another's, on the Users page).
     */
    @Transactional(readOnly = true)
    public @NonNull AccountDeletionPreview preview(Users.Actor actor, UUID userId, boolean own) {
        AppUser user = users.requireMayDelete(actor, userId, own);
        List<GameSession> owned = campaigns.findByOwnerUserId(userId);
        Set<UUID> ownedIds = owned.stream().map(GameSession::getId).collect(Collectors.toSet());
        List<UUID> otherIds = participants.findByUserIdOrderByCreatedAtDesc(userId).stream()
                .map(Participant::getSessionId)
                .filter(id -> !ownedIds.contains(id))
                .toList();
        Map<UUID, GameSession> others = campaigns.findCommitted(otherIds);
        return new AccountDeletionPreview(user.getDisplayName(),
                owned.stream().filter(campaign -> campaign.getTrashedAt() == null).map(GameSession::getName).toList(),
                owned.stream().filter(campaign -> campaign.getTrashedAt() != null).map(GameSession::getName).toList(),
                otherIds.stream().filter(others::containsKey).map(id -> others.get(id).getName()).toList(),
                generator.projectsOf(GeneratorOwner.ofUser(userId)).stream().map(GeneratorProject::getName).toList());
    }

    /**
     * Deletes the account, for the actor who may ({@code own} as for {@link #preview}). The other players of each
     * campaign the user leaves get its events from {@code publish}, and the sheets that rolled on their deleted table
     * projects from {@code publishSheet}, each in the campaign's turn. The participants whose connections are to be
     * closed go to {@code cutOff}: everybody in the deleted campaigns, and the user in the others, each as soon as the
     * step that took them away is done, so also when a later step fails.
     * <p>
     * In no transaction of its own: each step has one (one campaign each), and it would only hold a connection.
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public void delete(Users.Actor actor, UUID userId, boolean own, Consumer<CampaignEvent> publish,
                       Consumer<CharacterSheets.Change> publishSheet, Consumer<UUID> cutOff) {
        users.requireMayDelete(actor, userId, own);
        // First, so that nothing more is done as them meanwhile
        signIns.endAll(users.identitiesOf(userId));
        for (GameSession campaign : campaigns.findByOwnerUserId(userId)) {
            UUID id = campaign.getId();
            state.inCampaignTurn(id, () -> campaigns.findAlsoInTrash(id)
                    .filter(found -> userId.equals(found.getOwnerUserId()))
                    .map(_ -> sessions.deleteCampaign(id))
                    .orElse(List.of()), ids -> ids.forEach(cutOff));
        }
        for (Participant member : participants.findAlsoInTrashByUserId(userId)) {
            UUID sessionId = member.getSessionId();
            state.inCampaignTurn(sessionId, () -> members.removeMember(sessionId, member.getId()), events -> {
                // Before it is announced: they are removed, also when that fails
                cutOff.accept(member.getId());
                events.forEach(event -> publish.accept(new CampaignEvent(sessionId, event)));
            });
        }
        for (GeneratorProject project : generator.projectsOf(GeneratorOwner.ofUser(userId))) {
            generator.deleteProject(project.getId());
            // The derived values that rolled on its tables say it is gone
            sheets.refreshForTables(project.getId(), publishSheet);
        }
        users.delete(userId);
    }
}
