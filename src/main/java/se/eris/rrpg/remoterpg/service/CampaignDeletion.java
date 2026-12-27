package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.PlannedSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.CampaignDeletionPreview;
import se.eris.rrpg.remoterpg.dto.Presence;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.PlannedSessionRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Predicate;

/**
 * Deletes a campaign, which puts it in the trash ({@link CampaignTrash}): for the one of its members who may (see
 * {@link Memberships.Member#mayDelete}), from their row on the home page, where the browser is in no campaign, and for
 * an admin; and tells what goes with a campaign before it is deleted, there and on the admins' page.
 */
@Service
public class CampaignDeletion {

    private final GameSessionRepository campaigns;
    private final ParticipantRepository participants;
    private final PlannedSessionRepository planned;
    private final PresenceTracker presence;
    private final SessionService sessions;
    private final PlayState state;
    private final Authorization authorization;
    private final Users users;
    private final GameMapRepository maps;
    private final Journeys journeys;
    private final TravelSuggestions suggestions;
    private final Clock clock = Clock.systemUTC();

    public CampaignDeletion(GameSessionRepository campaigns, ParticipantRepository participants,
                            PlannedSessionRepository planned, PresenceTracker presence, SessionService sessions,
                            PlayState state, Authorization authorization, Users users, GameMapRepository maps,
                            Journeys journeys, TravelSuggestions suggestions) {
        this.maps = maps;
        this.journeys = journeys;
        this.suggestions = suggestions;
        this.users = users;
        this.authorization = authorization;
        this.campaigns = campaigns;
        this.participants = participants;
        this.planned = planned;
        this.presence = presence;
        this.sessions = sessions;
        this.state = state;
    }

    /** What deleting the campaign takes with it; {@code asking} tells which of its members the one asking is. */
    @Transactional(readOnly = true)
    public @NonNull CampaignDeletionPreview preview(UUID campaignId, Predicate<Participant> asking) {
        GameSession campaign = campaigns.require(campaignId);
        List<CampaignDeletionPreview.Member> others = participants.findBySessionIdOrderByCreatedAt(campaignId).stream()
                .filter(asking.negate())
                .map(member -> new CampaignDeletionPreview.Member(member.getDisplayName(),
                        presence.presenceOf(campaignId, member.getId()).shown() == Presence.CONNECTED))
                .toList();
        Instant next = planned.findBySessionIdInAndStartsAtAfterOrderByStartsAt(List.of(campaignId), clock.instant())
                .stream()
                .filter(session -> !session.canceled())
                .map(PlannedSession::getStartsAt)
                .findFirst().orElse(null);
        return new CampaignDeletionPreview(campaign.getName(), others, next);
    }

    /** What deleting their campaign takes with it, for a member who may delete it; 403 for any other. */
    @Transactional(readOnly = true)
    public @NonNull CampaignDeletionPreview preview(Memberships.Member member) {
        requireMayDownload(member);
        requireApproved(sessions.ownerOf(member.sessionId()));
        return preview(member.sessionId(), other -> other.getId().equals(member.participantId()));
    }

    /** Refuses (403) a member who may not download the campaign from the home page: its owner may, approved or not. */
    @Transactional(readOnly = true)
    public void requireMayDownload(Memberships.Member member) {
        UUID owner = sessions.ownerOf(member.sessionId());
        if (!member.mayDelete(owner, authorization.gmsOwn(owner))) {
            throw refused();
        }
    }

    /**
     * Puts the member's campaign in the trash. Whether they may is told in the campaign's turn, from the campaign as it
     * is then: one handed to another owner, or a member no longer a GM, a moment before is refused. Returns the
     * participants who were in it, whose connections the caller closes.
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public @NonNull List<UUID> delete(Memberships.Member member) {
        UUID campaignId = member.sessionId();
        return trash(campaignId, false, campaign -> {
            boolean stillGm = participants.findByIdAndSessionId(member.participantId(), campaignId)
                    .map(now -> now.getRole() == Role.GM).orElse(false);
            UUID owner = campaign.getOwnerUserId();
            if (!stillGm || !member.mayDelete(owner, authorization.gmsOwn(owner))) {
                throw refused();
            }
            requireApproved(owner);
        });
    }

    /** Refuses the owner while their account waits for approval; {@code owner} is null for a campaign nobody owns. */
    private void requireApproved(@Nullable UUID owner) {
        users.requireApprovedOwner(owner, "delete the campaign");
    }

    /**
     * Puts the campaign in the trash, for a caller who has checked who may: its owner, or an admin of the server
     * ({@code byAdmin}), whose deletion the owner cannot undo. Returns as {@link #delete(Memberships.Member)}.
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public @NonNull List<UUID> delete(UUID campaignId, boolean byAdmin) {
        return trash(campaignId, byAdmin, _ -> {
        });
    }

    private @NonNull List<UUID> trash(UUID campaignId, boolean byAdmin, Consumer<GameSession> check) {
        List<UUID> cutOff = new ArrayList<>();
        state.inCampaignTurn(campaignId, () -> {
            GameSession campaign = campaigns.require(campaignId);
            check.accept(campaign);
            campaign.setTrashedAt(clock.instant());
            campaign.setTrashedByAdmin(byAdmin);
            campaign.setOfferedToUserId(null);
            List<UUID> mapIds = maps.findBySessionIdOrderBySortOrder(campaignId).stream().map(GameMap::getId).toList();
            // Nobody is there from now on; their heartbeats stop as they are cut off
            state.afterCommit(() -> {
                presence.removeSession(campaignId);
                journeys.forget(campaignId);
                suggestions.forgetMaps(mapIds);
            });
            return participants.findBySessionIdOrderByCreatedAt(campaignId).stream().map(Participant::getId).toList();
        }, cutOff::addAll);
        return cutOff;
    }

    private static RuntimeException refused() {
        return Errors.forbidden("Only the campaign's owner can delete or download it");
    }
}
