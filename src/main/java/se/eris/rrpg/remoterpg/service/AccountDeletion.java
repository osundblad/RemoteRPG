package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.GeneratorProject;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.AccountDeletionPreview;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.SharedCampaigns;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.SignInSessions;
import se.eris.rrpg.remoterpg.service.CampaignMembers.CampaignEvent;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.stream.Collectors;

/**
 * Deletes a user's account and what belongs to it (see AccessControl.md): the user themselves from the home page, or
 * an admin from the Users page ({@link Users#requireMayDelete}). The user is blocked while the rest goes, so that
 * nothing is made as them meanwhile, and every browser signed in to the account is signed out; the campaigns they own
 * are deleted, with everybody in them cut off, but those that others are in stay with them, without an owner, when
 * whoever deletes the account chose so ({@link SharedCampaigns}); they leave the other campaigns they are in, as a
 * removed player does (their characters become the GMs'); their table projects are deleted; and last the user, with
 * their ways to sign in. Signing in again later makes a new account, waiting for approval.
 * <p>
 * The play state is changed one campaign at a time, each in its turn and a transaction of its own, so nothing is left
 * half done in one campaign. When a step fails, what was done stays done, and deleting again finishes the rest.
 */
@Slf4j
@Service
public class AccountDeletion {

    /**
     * How many times what is the user's is looked for and deleted at most. Once is enough unless a request let in
     * before the deletion started was still making something, and there are only so many of those.
     */
    static final int MOST_ROUNDS = 5;

    private final Users users;
    private final GameSessionRepository campaigns;
    private final ParticipantRepository participants;
    private final SessionService sessions;
    private final CampaignMembers members;
    private final GeneratorService generator;
    private final CharacterSheets sheets;
    private final TableRefreshes refreshes;
    private final SignInSessions signIns;
    private final PlayState state;
    private final ApplicationEventPublisher events;

    public AccountDeletion(Users users, GameSessionRepository campaigns, ParticipantRepository participants,
                           SessionService sessions, CampaignMembers members, GeneratorService generator,
                           CharacterSheets sheets, SignInSessions signIns, PlayState state,
                           ApplicationEventPublisher events, TableRefreshes refreshes) {
        this.refreshes = refreshes;
        this.events = events;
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
        List<GameSession> live = owned.stream().filter(campaign -> campaign.getTrashedAt() == null).toList();
        Map<UUID, List<Participant>> inThem = participants.findCommittedIn(live.stream().map(GameSession::getId)
                .toList());
        List<String> alone = new ArrayList<>();
        List<AccountDeletionPreview.Shared> shared = new ArrayList<>();
        for (GameSession campaign : live) {
            List<Participant> besides = besides(userId, inThem.getOrDefault(campaign.getId(), List.of()));
            if (besides.isEmpty()) {
                alone.add(campaign.getName());
            } else {
                shared.add(shared(campaign, besides, own));
            }
        }
        return new AccountDeletionPreview(user.getDisplayName(), alone, shared,
                owned.stream().filter(campaign -> campaign.getTrashedAt() != null).map(GameSession::getName).toList(),
                otherIds.stream().filter(others::containsKey).map(id -> others.get(id).getName()).toList(),
                generator.projectsOf(GeneratorOwner.ofUser(userId)).stream().map(GeneratorProject::getName).toList());
    }

    /** Those of the campaign's participants who are not the user. */
    private static @NonNull List<Participant> besides(UUID userId, List<Participant> inIt) {
        return inIt.stream().filter(member -> !userId.equals(member.getUserId())).toList();
    }

    /** A campaign that others are in; whom it is offered to is told to its owner alone ({@code own}). */
    private static AccountDeletionPreview.@NonNull Shared shared(GameSession campaign, List<Participant> besides,
                                                                 boolean own) {
        List<Participant> gms = besides.stream().filter(member -> member.getRole() == Role.GM).toList();
        return new AccountDeletionPreview.Shared(campaign.getName(), besides.size() - gms.size(),
                gms.stream().map(Participant::getDisplayName).toList(),
                gms.stream().filter(gm -> own && campaign.isOfferedTo(gm)).map(Participant::getDisplayName)
                        .findFirst().orElse(null));
    }

    /**
     * Deletes the account, for the actor who may ({@code own} as for {@link #preview}). The other players of each
     * campaign the user leaves get its events from {@code publish}, and the sheets that rolled on their deleted table
     * projects from {@code publishSheet}, each in the campaign's turn. The user goes to {@code cutOffUser} once they
     * are blocked, to have every connection of theirs closed; the participants whose connections are to be closed go to
     * {@code cutOff}: everybody in the deleted campaigns, and the user in the others, each as soon as the step that
     * took them away is done, so also when a later step fails.
     * <p>
     * {@code shared} is what was chosen for the campaigns the user owns that others are in, null when there were none
     * to choose for: when there are after all, as somebody has joined one since, it is refused (409).
     * <p>
     * The user is blocked first ({@link Users#startDeletion}). When the deletion fails, one who was deleting their own
     * account is let back in, to try again; one an admin was deleting stays blocked, and so does anybody when the
     * server stops or the database does not answer then: an admin deletes the rest or lets them in.
     * <p>
     * In no transaction of its own: each step has one (one campaign each), and it would only hold a connection.
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public void delete(Users.Actor actor, UUID userId, boolean own, @Nullable SharedCampaigns shared,
                       Consumer<CampaignEvent> publish, Consumer<CharacterSheets.Change> publishSheet,
                       Consumer<UUID> cutOffUser, Consumer<UUID> cutOff) {
        // Before the user is blocked, so that a choice not made changes nothing
        if (shared == null && !preview(actor, userId, own).sharedCampaigns().isEmpty()) {
            throw notChosen();
        }
        Users.DeletionStarted started = users.startDeletion(actor, userId, own);
        List<UUID> left = new ArrayList<>();
        try {
            cutOffUser.accept(userId);
            signIns.endAll(started.ways());
            // Asked again before anything is deleted: somebody may have joined one of the campaigns since. One who
            // joins even later is met in that campaign's turn, when campaigns before it are gone already.
            if (shared == null && othersAreInTheirs(userId)) {
                throw notChosen();
            }
            for (int round = 0; round < MOST_ROUNDS; round++) {
                deleteWhatIsTheirs(userId, shared, left, publish, publishSheet, cutOff);
                if (users.delete(userId, started)) {
                    endSignInsMadeMeanwhile(started);
                    return;
                }
            }
            throw Errors.conflict("Something was added to the account while it was deleted. Delete it again.");
        } catch (RuntimeException | Error failure) {
            letBackIn(userId, started, failure);
            throw failure;
        } finally {
            // Also when a later step failed: those left have no owner all the same. An admin who chose so knows.
            if (own && !left.isEmpty()) {
                events.publishEvent(new CampaignsLeft(left.size()));
            }
        }
    }

    /**
     * Ends the sign-ins stored since the first were ended, so that none counts for a new account of the same way to
     * sign in. The account is gone by now, whatever comes of this.
     */
    private void endSignInsMadeMeanwhile(Users.DeletionStarted started) {
        try {
            signIns.endAll(started.ways());
        } catch (RuntimeException e) {
            log.warn("The sign-ins of a deleted account were not ended a second time", e);
        }
    }

    /** Whether others are in a campaign the user owns, as committed; one in the trash goes whoever is in it. */
    private boolean othersAreInTheirs(UUID userId) {
        List<UUID> live = campaigns.findByOwnerUserId(userId).stream()
                .filter(campaign -> campaign.getTrashedAt() == null).map(GameSession::getId).toList();
        return participants.findCommittedIn(live).values().stream().anyMatch(inIt -> !besides(userId, inIt).isEmpty());
    }

    private static @NonNull RuntimeException notChosen() {
        return Errors.conflict("Others are in a campaign that goes with the account. "
                + "Choose first whether it is left to them or deleted.");
    }

    /** Lets a user whose own deletion failed back in; a failure of that too is told with the first one. */
    private void letBackIn(UUID userId, Users.DeletionStarted started, Throwable failure) {
        try {
            users.deletionFailed(userId, started);
        } catch (RuntimeException e) {
            failure.addSuppressed(e);
        }
    }

    /** What came of a campaign the user owned: who was in it when it was deleted, or else what to tell it. */
    private record Gone(List<UUID> cutOff, List<BoardEvent> events) {
    }

    /**
     * Deletes the campaign, which is the user's, or leaves it to those in it, without the user. Which is told from who
     * is in it now, in its turn: one nobody else is in goes, and so does one in the trash.
     */
    private @NonNull Gone endOwnership(GameSession campaign, UUID userId, @Nullable SharedCampaigns shared,
                                       List<UUID> left) {
        List<Participant> inIt = participants.findBySessionIdOrderByCreatedAt(campaign.getId());
        if (campaign.getTrashedAt() != null || besides(userId, inIt).isEmpty() || shared == SharedCampaigns.DELETE) {
            return new Gone(sessions.deleteCampaign(campaign.getId()), List.of());
        }
        if (shared == null) {
            throw notChosen();
        }
        List<UUID> theirs = inIt.stream().filter(member -> userId.equals(member.getUserId()))
                .map(Participant::getId).toList();
        List<BoardEvent> told = members.leaveWithoutOwner(campaign, Instant.now());
        state.afterCommit(() -> left.add(campaign.getId()));
        return new Gone(theirs, told);
    }

    /**
     * Deletes the campaigns the user owns, or leaves those that others are in to them ({@code shared}; their ids are
     * added to {@code left}), and their table projects, and takes them out of the other campaigns.
     */
    private void deleteWhatIsTheirs(UUID userId, @Nullable SharedCampaigns shared, List<UUID> left,
                                    Consumer<CampaignEvent> publish, Consumer<CharacterSheets.Change> publishSheet,
                                    Consumer<UUID> cutOff) {
        for (GameSession campaign : campaigns.findByOwnerUserId(userId)) {
            UUID id = campaign.getId();
            state.inCampaignTurn(id, () -> campaigns.findAlsoInTrash(id)
                    .filter(found -> userId.equals(found.getOwnerUserId()))
                    .map(found -> endOwnership(found, userId, shared, left))
                    .orElse(new Gone(List.of(), List.of())), gone -> {
                gone.cutOff().forEach(cutOff);
                gone.events().forEach(event -> publish.accept(new CampaignEvent(id, event)));
            });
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
            sheets.refreshForTables(project.getId(), publishSheet,
                    refreshes.again(sheets, publishSheet));
        }
    }
}
