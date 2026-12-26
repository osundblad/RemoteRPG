package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.AdminTrashedCampaign;
import se.eris.rrpg.remoterpg.dto.TrashedCampaign;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.io.IOException;
import java.io.OutputStream;
import java.time.Duration;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.stream.Collectors;

/**
 * The deleted campaigns, which wait {@link #KEPT} before they are deleted for good. Everything of a campaign stays as
 * it was meanwhile (its members, their logins and rejoin keys, its invitation code, its planned sessions), so restoring
 * it brings all of it back; but nothing reaches it: {@link GameSessionRepository} and {@link ParticipantRepository}
 * leave it out of all they find, except where they are asked for the trash. Whoever may delete a campaign restores it
 * and deletes it for good; one an admin of the server deleted, only an admin does (see AccessControl.md).
 */
@Slf4j
@Service
public class CampaignTrash {

    /** How long a deleted campaign can be restored. */
    public static final Duration KEPT = Duration.ofDays(30);

    private final GameSessionRepository campaigns;
    private final ParticipantRepository participants;
    private final AppUserRepository users;
    private final Memberships memberships;
    private final SessionService sessions;
    private final ArchiveService archives;
    private final PlayState state;
    private final Authorization authorization;
    private final Users accounts;

    public CampaignTrash(GameSessionRepository campaigns, ParticipantRepository participants, AppUserRepository users,
                         Memberships memberships, SessionService sessions, ArchiveService archives,
                         PlayState state, Authorization authorization, Users accounts) {
        this.accounts = accounts;
        this.authorization = authorization;
        this.archives = archives;
        this.campaigns = campaigns;
        this.participants = participants;
        this.users = users;
        this.memberships = memberships;
        this.sessions = sessions;
        this.state = state;
    }

    /**
     * The campaigns in the trash that the browser's logins ({@code logins}, those to campaigns in the trash) or the
     * user signed in on it (null for none) may delete, the latest deleted first; one an admin deleted too.
     */
    @Transactional(readOnly = true)
    public @NonNull List<TrashedCampaign> of(List<ParticipantPrincipal> logins, @Nullable UUID userId) {
        List<Memberships.Member> places = memberships.allInTrash(logins, userId);
        List<UUID> ids = places.stream().map(Memberships.Member::sessionId).distinct().toList();
        Map<UUID, GameSession> found = campaigns.findCommittedInTrash(ids);
        Map<UUID, List<Participant>> inThem = participants.findCommittedIn(found.keySet());
        return places.stream()
                .filter(place -> found.containsKey(place.sessionId())
                        && mayDelete(place, found.get(place.sessionId())))
                .map(place -> {
                    GameSession campaign = found.get(place.sessionId());
                    return new TrashedCampaign(place.participantId(), campaign.getName(), campaign.getTrashedAt(),
                            goneAt(campaign), campaign.isTrashedByAdmin(),
                            inThem.getOrDefault(campaign.getId(), List.of()).size() > 1);
                })
                .sorted(Comparator.comparing(TrashedCampaign::trashedAt).reversed())
                .toList();
    }

    /** Every campaign in the trash, the latest deleted first, for an admin. */
    @Transactional(readOnly = true)
    public @NonNull List<AdminTrashedCampaign> all() {
        List<GameSession> found = campaigns.findAllInTrash();
        Map<UUID, List<Participant>> inThem =
                participants.findCommittedIn(found.stream().map(GameSession::getId).toList());
        Map<UUID, String> owners = users.findAllById(found.stream().map(GameSession::getOwnerUserId)
                        .filter(Objects::nonNull).collect(Collectors.toSet())).stream()
                .collect(Collectors.toMap(AppUser::getId, AppUser::label));
        return found.stream().map(campaign -> {
            List<Participant> members = inThem.getOrDefault(campaign.getId(), List.of());
            return new AdminTrashedCampaign(campaign.getId(), campaign.getName(),
                    members.stream().filter(member -> member.getRole() == Role.GM).map(Participant::getDisplayName)
                            .findFirst().orElse("Unknown"),
                    campaign.getOwnerUserId() == null ? null : owners.get(campaign.getOwnerUserId()),
                    members.size(), campaign.getTrashedAt(), goneAt(campaign), campaign.isTrashedByAdmin());
        }).toList();
    }

    private static Instant goneAt(GameSession campaign) {
        return campaign.getTrashedAt().plus(KEPT);
    }

    /**
     * Restores the member's campaign, as it was. It is among their campaigns on the home page then, also when they had
     * archived it.
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public void restore(Memberships.Member member) {
        inTrash(member.sessionId(), campaign -> {
            requireMay(member, campaign);
            restore(campaign);
            participants.findBySessionIdOrderByCreatedAt(member.sessionId()).stream()
                    .filter(place -> place.getId().equals(member.participantId()))
                    .forEach(place -> place.setArchivedAt(null));
        });
    }

    /** Restores the campaign, for a caller who has checked that an admin asks. */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public void restore(UUID campaignId) {
        inTrash(campaignId, CampaignTrash::restore);
    }

    private static void restore(GameSession campaign) {
        campaign.setTrashedAt(null);
        campaign.setTrashedByAdmin(false);
    }

    /** The name of the member's campaign in the trash, once they may download it: its owner, approved or not. */
    @Transactional(readOnly = true)
    public @NonNull String requireMayDownload(Memberships.Member member) {
        GameSession campaign = campaigns.findInTrash(member.sessionId()).orElseThrow(CampaignTrash::notThere);
        requireMay(member, campaign);
        return campaign.getName();
    }

    /** Writes the archive of a campaign in the trash, before it is deleted for good, for a caller who checked who may. */
    public void export(UUID campaignId, OutputStream out) throws IOException {
        campaigns.<IOException>readingFromTrash(campaignId, () -> {
            archives.export(campaignId, out);
            return null;
        });
    }

    /** Deletes the member's campaign, in the trash already, for good with everything in it. */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public void deleteForGood(Memberships.Member member) {
        inTrash(member.sessionId(), campaign -> {
            requireMay(member, campaign);
            accounts.requireApprovedOwner(campaign.getOwnerUserId(), "delete the campaign for good");
            sessions.deleteCampaign(campaign.getId());
        });
    }

    /** Deletes the campaign, in the trash already, for good, for a caller who has checked that an admin asks. */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public void deleteForGood(UUID campaignId) {
        inTrash(campaignId, campaign -> sessions.deleteCampaign(campaign.getId()));
    }

    /**
     * Changes a campaign in the trash in its turn, from what it is then: 404 for one restored or gone meanwhile, which
     * is not deleted for good then.
     */
    private void inTrash(UUID campaignId, Consumer<GameSession> change) {
        state.inCampaignTurn(campaignId, () -> {
            GameSession campaign = campaigns.findInTrash(campaignId)
                    .orElseThrow(CampaignTrash::notThere);
            change.accept(campaign);
            return campaignId;
        }, _ -> {
        });
    }

    private static RuntimeException notThere() {
        return Errors.notFound("That campaign is not in the trash");
    }

    private boolean mayDelete(Memberships.Member member, GameSession campaign) {
        return member.mayDelete(campaign.getOwnerUserId(), authorization.gmsOwn(campaign.getOwnerUserId()));
    }

    private void requireMay(Memberships.Member member, GameSession campaign) {
        boolean stillGm = participants.findBySessionIdOrderByCreatedAt(campaign.getId()).stream()
                .anyMatch(now -> now.getId().equals(member.participantId()) && now.getRole() == Role.GM);
        if (!stillGm || !mayDelete(member, campaign)) {
            throw Errors.forbidden("Only the campaign's owner can restore it or delete it for good");
        }
        if (campaign.isTrashedByAdmin()) {
            throw Errors.forbidden("An admin of this server deleted the campaign: ask them if you want it back");
        }
    }

    /** Deletes the campaigns for good that have been in the trash for {@link #KEPT}, looking every hour. */
    @Scheduled(fixedDelayString = "PT1H", initialDelayString = "PT10M")
    public void empty() {
        empty(Instant.now());
    }

    /** {@link #empty()} as at {@code now}: one that cannot be deleted keeps none of the others. */
    void empty(Instant now) {
        Instant before = now.minus(KEPT);
        for (UUID id : campaigns.findIdsTrashedBefore(before)) {
            try {
                state.inCampaignTurn(id, () -> campaigns.findInTrash(id)
                        // As it is now: one restored, or deleted again, meanwhile stays
                        .filter(campaign -> campaign.getTrashedAt().isBefore(before))
                        .map(campaign -> sessions.deleteCampaign(campaign.getId())), _ -> {
                });
                log.info("Deleted campaign {} for good: its time in the trash was up", id);
            } catch (RuntimeException e) {
                log.warn("Could not delete campaign {} in the trash for good: {}", id, e.getClass().getSimpleName());
            }
        }
    }
}
