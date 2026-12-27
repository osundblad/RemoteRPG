package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.Handout;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.AddHandoutCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.BoardEvent.Private;
import se.eris.rrpg.remoterpg.dto.HandoutDto;
import se.eris.rrpg.remoterpg.dto.OpenHandoutCommand;
import se.eris.rrpg.remoterpg.dto.RemoveHandoutCommand;
import se.eris.rrpg.remoterpg.dto.UpdateHandoutCommand;
import se.eris.rrpg.remoterpg.repository.HandoutRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import static se.eris.rrpg.remoterpg.service.BoardValidation.MAX_HANDOUTS_PER_CAMPAIGN;
import static se.eris.rrpg.remoterpg.service.BoardValidation.handoutText;
import static se.eris.rrpg.remoterpg.service.BoardValidation.handoutTitle;
import static se.eris.rrpg.remoterpg.service.BoardValidation.requireNewId;

/**
 * The GM's handouts: made, changed, revealed, opened on the players' screens and deleted by the GM only. Each change
 * comes as one event for the GM topic, with what each player it concerns gets of it privately (see
 * {@link BoardEvent#privately()}): the handout without its GM text when they may read it, or its removal when they
 * could and no longer can. Players never hear of a handout that is not for them.
 */
@Service
@Transactional
public class HandoutCommands {

    private final HandoutRepository handouts;
    private final ParticipantRepository participants;
    private final BoardAccess access;
    /** What was deleted lately, for its deleter to put back. */
    private final UndoStash undo;
    private final ApplicationEventPublisher events;
    /** What a recap is dated by. */
    private final PastSessions pastSessions;
    /** What is taken now, on top of the most the code takes. */
    private final Limits limits;

    public HandoutCommands(HandoutRepository handouts, ParticipantRepository participants, BoardAccess access,
                           UndoStash undo, ApplicationEventPublisher events, PastSessions pastSessions,
                           Limits limits) {
        this.limits = limits;
        this.pastSessions = pastSessions;
        this.handouts = handouts;
        this.participants = participants;
        this.access = access;
        this.undo = undo;
        this.events = events;
    }

    /**
     * Makes a new handout, hidden from the players, or a recap of the past session that started at the command's
     * {@code recapOf}. The client makes the id, so it can open the editor at once.
     */
    public BoardEvent add(ParticipantPrincipal actor, UUID sessionId, AddHandoutCommand cmd) {
        Authorization.requireGm(actor, sessionId);
        if (cmd.id() == null) {
            throw Errors.badRequest("Handout id is required");
        }
        requireNewId(handouts, undo, cmd.id(), "Handout already exists");
        requireRoom(sessionId, 1, limits.of(Limit.HANDOUTS_PER_CAMPAIGN));
        String title = handoutTitle(cmd.title());
        limits.requireLength(Limit.TITLE_LENGTH, "Handout title", title, null);
        Handout made = new Handout(cmd.id(), sessionId, title);
        made.setRecapOf(cmd.recapOf());
        dated(made);
        made.setDiscordPost(cmd.recapOf() != null && cmd.discordPost());
        Handout handout = handouts.save(made);
        return changed(handout, Set.of());
    }

    /**
     * Sets a handout's title, picture, texts, whether it is revealed and whom it is for. Revealing it marks it as just
     * shown, so the players it is for find it at the top of their lists.
     */
    public BoardEvent update(ParticipantPrincipal actor, UUID sessionId, UpdateHandoutCommand cmd) {
        Authorization.requireGm(actor, sessionId);
        Handout handout = handout(sessionId, cmd.handoutId());
        Set<UUID> before = readers(handout);
        String title = handoutTitle(cmd.title());
        String playerText = handoutText(cmd.playerText());
        String gmText = handoutText(cmd.gmText());
        limits.requireLength(Limit.TITLE_LENGTH, "Handout title", title, handout.getTitle());
        limits.requireLength(Limit.NOTE_TEXT_LENGTH, "Handout text", playerText, handout.getPlayerText());
        limits.requireLength(Limit.NOTE_TEXT_LENGTH, "Handout text", gmText, handout.getGmText());
        access.requireImageOrNone(sessionId, cmd.imageId());
        List<UUID> players = players(sessionId, cmd.players());
        boolean firstShown = cmd.revealed() && handout.getShownAt() == null;
        if (cmd.revealed() && !handout.isRevealed()) {
            handout.markShown(Instant.now());
        }
        if (cmd.discordPost() != null && handout.isRecap()) {
            handout.setDiscordPost(cmd.discordPost());
        }
        handout.setTitle(title);
        handout.setPlayerText(playerText);
        handout.setGmText(gmText);
        handout.setImageId(cmd.imageId());
        handout.setRevealed(cmd.revealed());
        if (cmd.revealed()) {
            dated(handout);
        }
        handout.setToAll(cmd.toAll());
        handout.setPlayers(players);
        BoardEvent event = changed(handouts.save(handout), before);
        if (firstShown) {
            recapShown(sessionId, handout);
        }
        return event;
    }

    /**
     * Dates a recap by what the players saw of its session, as they are to get it: when it is made, and again when it is
     * shown to them, for they may have seen more since.
     */
    private void dated(Handout handout) {
        if (handout.isRecap()) {
            handout.setRecapOf(pastSessions.recapDate(handout.getSessionId(), handout.getRecapOf()));
        }
    }

    /** Opens a handout on the screens of the players it is for, revealing it first if it is hidden. */
    public BoardEvent open(ParticipantPrincipal actor, UUID sessionId, OpenHandoutCommand cmd) {
        Authorization.requireGm(actor, sessionId);
        Handout handout = handout(sessionId, cmd.handoutId());
        boolean firstShown = handout.getShownAt() == null;
        handout.setRevealed(true);
        handout.markShown(Instant.now());
        dated(handout);
        handouts.save(handout);
        if (firstShown) {
            recapShown(sessionId, handout);
        }
        HandoutDto shown = forPlayers(handout);
        List<Private> privately = readers(handout).stream()
                .map(p -> new Private(p, BoardEvent.handoutOpened(shown, null)))
                .toList();
        return BoardEvent.handoutOpened(HandoutDto.from(handout), privately);
    }

    /**
     * A handout was shown to the players for the first time: a recap for every player whose text is to be posted in
     * Discord is, once the change has been committed (see {@link CampaignDiscord#recapShown}).
     */
    private void recapShown(UUID sessionId, Handout handout) {
        if (handout.isRecap() && handout.isDiscordPost() && handout.isToAll()) {
            events.publishEvent(new RecapShown(sessionId, handout.getTitle(), handout.getPlayerText()));
        }
    }

    /** Deletes a handout, kept under the undo id for the GM to put back. */
    public BoardEvent remove(ParticipantPrincipal actor, UUID sessionId, RemoveHandoutCommand cmd) {
        Authorization.requireGm(actor, sessionId);
        Handout handout = handout(sessionId, cmd.handoutId());
        Set<UUID> before = readers(handout);
        handouts.delete(handout);
        undo.keep(cmd.undoId(), actor, sessionId, null, kept -> kept.handouts.add(handout));
        return BoardEvent.handoutRemoved(handout.getId(), removedFor(handout.getId(), before));
    }

    /**
     * Puts back deleted handouts that are still gone, as they were, for those they are for who are still in the
     * campaign: GM only, and not past the campaign's limit. The events are those of making each again.
     */
    List<BoardEvent> putBack(ParticipantPrincipal actor, UUID sessionId, List<Handout> kept) {
        Authorization.requireGm(actor, sessionId);
        List<Handout> back = handouts.stillGone(sessionId, kept);
        requireRoom(sessionId, back.size(), MAX_HANDOUTS_PER_CAMPAIGN);
        Set<UUID> members = participants.findBySessionIdOrderByCreatedAt(sessionId).stream()
                .map(Participant::getId).collect(Collectors.toSet());
        List<BoardEvent> events = new ArrayList<>();
        for (Handout handout : back) {
            handout.getPlayers().removeIf(p -> !members.contains(p));
            handouts.insert(handout);
            events.add(changed(handout, Set.of()));
        }
        return events;
    }

    /**
     * The campaign's handouts as the actor gets them: all of them for the GM, unless {@code asPlayers}; otherwise
     * those the actor may read, without what players do not get (for the GM as players: those revealed to every
     * player).
     */
    @Transactional(readOnly = true)
    public @NonNull List<HandoutDto> visibleTo(ParticipantPrincipal actor, UUID sessionId, boolean asPlayers) {
        List<Handout> all = handouts.findBySessionId(sessionId);
        if (actor.isGm() && !asPlayers) {
            return all.stream().map(HandoutDto::from).toList();
        }
        List<Handout> theirs = all.stream()
                .filter(h -> actor.isGm() ? h.isRevealed() && h.isToAll() : h.isFor(actor.participantId()))
                .toList();
        PastSessions.RecapDates dates = theirs.stream().anyMatch(Handout::isRecap)
                ? pastSessions.recapDates(sessionId) : null;
        return theirs.stream().map(h -> forPlayers(h, dates)).toList();
    }

    /** The handout as the players get it (see {@link #forPlayers(Handout, PastSessions.RecapDates)}). */
    private @NonNull HandoutDto forPlayers(Handout handout) {
        return forPlayers(handout, handout.isRecap() ? pastSessions.recapDates(handout.getSessionId()) : null);
    }

    /**
     * The handout as the players get it: without what is the GM's, and a recap dated by what the players saw of its
     * session, by the campaign's {@code dates} (which a handout that is no recap does without). A recap of a session
     * they saw nothing of, or one older than the logs, is dated by when it was shown to them: also one that still has
     * the GM's start, from before recaps were dated by what the players saw, or from while they had seen nothing yet.
     */
    private static @NonNull HandoutDto forPlayers(Handout handout, PastSessions.@Nullable RecapDates dates) {
        if (!handout.isRecap() || dates == null) {
            return HandoutDto.from(handout).redacted(null);
        }
        Instant seen = dates.seen(handout.getRecapOf());
        Instant shown = handout.getShownAt() != null ? handout.getShownAt() : handout.getCreatedAt();
        return HandoutDto.from(handout).redacted(seen != null ? seen : shown);
    }

    /**
     * A handout changed: the GM gets it whole; each player who may read it now gets it without the GM text, and each
     * of {@code before}, those who could read it, who no longer can, gets its removal.
     */
    BoardEvent changed(Handout handout, Set<UUID> before) {
        Set<UUID> after = readers(handout);
        List<Private> privately = new ArrayList<>();
        if (!after.isEmpty()) {
            HandoutDto shown = forPlayers(handout);
            after.forEach(p -> privately.add(new Private(p, BoardEvent.handoutUpdated(shown, null))));
        }
        before.stream().filter(p -> !after.contains(p))
                .forEach(p -> privately.add(new Private(p, BoardEvent.handoutRemoved(handout.getId(), null))));
        return BoardEvent.handoutUpdated(HandoutDto.from(handout), privately);
    }

    /** The removal of a handout for each of the players who could read it. */
    private static @NonNull List<Private> removedFor(UUID handoutId, Set<UUID> readers) {
        return readers.stream().map(p -> new Private(p, BoardEvent.handoutRemoved(handoutId, null))).toList();
    }

    /** The campaign's players who may read the handout now, in the order they joined. */
    @NonNull Set<UUID> readers(Handout handout) {
        if (!handout.isRevealed()) {
            return Set.of();
        }
        return participants.findBySessionIdOrderByCreatedAt(handout.getSessionId()).stream()
                .filter(p -> p.getRole() == Role.PLAYER && handout.isFor(p.getId()))
                .map(Participant::getId)
                .collect(Collectors.toCollection(LinkedHashSet::new));
    }

    /** The players a handout is to be for, once each: each must be one of the campaign's players. */
    private @NonNull List<UUID> players(UUID sessionId, @Nullable List<UUID> chosen) {
        if (chosen == null || chosen.isEmpty()) {
            return new ArrayList<>();
        }
        Set<UUID> players = participants.findBySessionIdOrderByCreatedAt(sessionId).stream()
                .filter(p -> p.getRole() == Role.PLAYER)
                .map(Participant::getId)
                .collect(Collectors.toSet());
        Set<UUID> once = new LinkedHashSet<>(chosen);
        if (!players.containsAll(once)) {
            throw Errors.badRequest("A handout can only be for the campaign's players");
        }
        return new ArrayList<>(once);
    }

    private void requireRoom(UUID sessionId, long more, long most) {
        if (more > 0 && handouts.countBySessionId(sessionId) + more > most) {
            throw Errors.badRequest("Too many handouts");
        }
    }

    /** The campaign's handout; 400 without an id, 404 when there is none. */
    private @NonNull Handout handout(UUID sessionId, UUID handoutId) {
        if (handoutId == null) {
            throw Errors.badRequest("Handout id is required");
        }
        return handouts.findIn(sessionId, handoutId).orElseThrow(() -> Errors.notFound("Handout not found"));
    }
}
