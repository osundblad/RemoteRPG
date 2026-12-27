package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.Clock;
import se.eris.rrpg.remoterpg.domain.ClockKind;
import se.eris.rrpg.remoterpg.dto.AddClockCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.ClockCommand;
import se.eris.rrpg.remoterpg.dto.ClockDto;
import se.eris.rrpg.remoterpg.dto.FillClockRequest;
import se.eris.rrpg.remoterpg.dto.RemoveClockCommand;
import se.eris.rrpg.remoterpg.dto.UpdateClockCommand;
import se.eris.rrpg.remoterpg.repository.ClockRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static se.eris.rrpg.remoterpg.service.BoardValidation.MAX_CLOCKS_PER_CAMPAIGN;
import static se.eris.rrpg.remoterpg.service.BoardValidation.clockName;
import static se.eris.rrpg.remoterpg.service.BoardValidation.clockSegments;
import static se.eris.rrpg.remoterpg.service.BoardValidation.requireNewId;

/**
 * The campaign's clocks: made, changed and deleted by the GM, and filled by the GM, or by the players too where the GM
 * lets them. Each change is one event; the players hear only of shown clocks, and lose one hidden from them or
 * deleted that they knew (see {@code PlayerFilter}).
 */
@Service
@Transactional
public class ClockCommands {

    /** Why a command without a clock's id is refused. */
    private static final String ID_REQUIRED = "Clock id is required";

    private final ClockRepository clocks;
    /** What was deleted lately, for its deleter to put back. */
    private final UndoStash undo;
    /** What is taken now, on top of the most the code takes. */
    private final Limits limits;

    public ClockCommands(ClockRepository clocks, UndoStash undo, Limits limits) {
        this.limits = limits;
        this.clocks = clocks;
        this.undo = undo;
    }

    /** Makes a new clock, empty and not on the board. The client makes the id. */
    public BoardEvent add(ParticipantPrincipal actor, UUID sessionId, AddClockCommand cmd) {
        Authorization.requireGm(actor, sessionId);
        if (cmd == null || cmd.id() == null) {
            throw Errors.badRequest(ID_REQUIRED);
        }
        requireNewId(clocks, undo, cmd.id(), "Clock already exists");
        requireRoom(sessionId, 1, limits.of(Limit.CLOCKS_PER_CAMPAIGN));
        String name = clockName(cmd.name());
        limits.requireLength(Limit.TITLE_LENGTH, "Clock name", name, null);
        Clock made = new Clock(cmd.id(), sessionId, name, clockSegments(cmd.segments()),
                cmd.kind() == null ? ClockKind.DANGER : cmd.kind(), cmd.shown());
        return BoardEvent.clockUpdated(ClockDto.from(clocks.save(made)), false);
    }

    /**
     * Changes what the command gives of a clock. With fewer segments than are filled, it is full: what was filled past
     * the new end is gone.
     */
    public BoardEvent update(ParticipantPrincipal actor, UUID sessionId, @Nullable UpdateClockCommand cmd) {
        Authorization.requireGm(actor, sessionId);
        Clock clock = clock(sessionId, cmd);
        boolean wasShown = clock.isShown();
        String name = cmd.name() == null ? clock.getName() : clockName(cmd.name());
        limits.requireLength(Limit.TITLE_LENGTH, "Clock name", name, clock.getName());
        int segments = cmd.segments() == null ? clock.getSegments() : clockSegments(cmd.segments());
        clock.setName(name);
        clock.setSegments(segments);
        clock.setFilled(Math.min(clock.getFilled(), segments));
        if (cmd.kind() != null) {
            clock.setKind(cmd.kind());
        }
        if (cmd.shown() != null) {
            clock.setShown(cmd.shown());
        }
        if (cmd.pinned() != null) {
            clock.setPinned(cmd.pinned());
        }
        if (cmd.playersFill() != null) {
            clock.setPlayersFill(cmd.playersFill());
        }
        return BoardEvent.clockUpdated(ClockDto.from(clocks.save(clock)), wasShown);
    }

    /** Deletes a clock, kept under the undo id for the GM to put back. */
    public BoardEvent remove(ParticipantPrincipal actor, UUID sessionId, @Nullable RemoveClockCommand cmd) {
        Authorization.requireGm(actor, sessionId);
        Clock clock = clock(sessionId, cmd);
        clocks.delete(clock);
        undo.keep(cmd.undoId(), actor, sessionId, null, kept -> kept.clocks.add(clock));
        return BoardEvent.clockRemoved(clock.getId(), clock.isShown());
    }

    /**
     * Puts back deleted clocks that are still gone, as they were: GM only, and not past the campaign's limit. The
     * events are those of making each again.
     */
    List<BoardEvent> putBack(ParticipantPrincipal actor, UUID sessionId, List<Clock> kept) {
        Authorization.requireGm(actor, sessionId);
        List<Clock> back = clocks.stillGone(sessionId, kept);
        requireRoom(sessionId, back.size(), MAX_CLOCKS_PER_CAMPAIGN);
        List<BoardEvent> events = new ArrayList<>();
        for (Clock clock : back) {
            clocks.insert(clock);
            events.add(BoardEvent.clockUpdated(ClockDto.from(clock), false));
        }
        return events;
    }

    /**
     * Sets how many of a clock's segments are filled, or adds to it, from none to all of them: the GM's any clock, a
     * player's one shown to the players that they may fill. For a shown clock the change goes in the Dice log (see
     * {@link Filled#line}).
     */
    public @NonNull Filled fill(ParticipantPrincipal actor, UUID sessionId, UUID clockId, FillClockRequest request) {
        Authorization.requireMember(actor, sessionId);
        Clock clock = clock(sessionId, clockId);
        if (!actor.isGm() && !clock.isShown()) {
            // A player hears nothing of a hidden clock, not even that it exists.
            throw Errors.notFound("Clock not found");
        }
        if (!actor.isGm() && !clock.isPlayersFill()) {
            throw Errors.forbidden("Only the GM fills this clock");
        }
        if (request == null || (request.value() == null) == (request.add() == null)) {
            throw Errors.badRequest("Give either how many segments are filled or how many to add");
        }
        int from = clock.getFilled();
        long wanted = request.value() != null ? request.value() : (long) from + request.add();
        int to = Math.clamp(wanted, 0, clock.getSegments());
        clock.setFilled(to);
        ClockDto changed = ClockDto.from(clocks.save(clock));
        BoardEvent event = BoardEvent.clockUpdated(changed, clock.isShown());
        boolean logged = clock.isShown() && from != to;
        return new Filled(event, changed, logged ? new Line("clock:" + clock.getId(), from, to) : null);
    }

    /**
     * What filling a clock did: the event, the clock as it is now, and for a shown clock the Dice log line to add or
     * join ({@code key} joins the caller's quick changes of the same clock on one line); null for none.
     */
    public record Filled(BoardEvent event, ClockDto clock, Line line) {

        /** What a Dice log line about the clock says, from how many segments were filled before to how many now. */
        public @NonNull String text(int before, int after) {
            return "%s %d/%d → %d/%d".formatted(clock.name(), before, clock.segments(), after, clock.segments());
        }
    }

    /** A Dice log line about a clock: its join key, and how many segments were filled before and after. */
    public record Line(String key, int from, int to) {
    }

    /**
     * The campaign's clocks as the actor gets them, in the order they were made: all of them for the GM, unless
     * {@code asPlayers}; otherwise the shown ones.
     */
    @Transactional(readOnly = true)
    public @NonNull List<ClockDto> visibleTo(ParticipantPrincipal actor, UUID sessionId, boolean asPlayers) {
        boolean all = actor.isGm() && !asPlayers;
        return clocks.findBySessionId(sessionId).stream()
                .filter(c -> all || c.isShown())
                .map(ClockDto::from)
                .toList();
    }

    private void requireRoom(UUID sessionId, long more, long most) {
        if (more > 0 && clocks.countBySessionId(sessionId) + more > most) {
            throw Errors.badRequest("Too many clocks");
        }
    }

    /** The clock the command is about; 400 without a command or an id, 404 when there is none. */
    private @NonNull Clock clock(UUID sessionId, @Nullable ClockCommand cmd) {
        if (cmd == null) {
            throw Errors.badRequest(ID_REQUIRED);
        }
        return clock(sessionId, cmd.clockId());
    }

    /** The campaign's clock; 400 without an id, 404 when there is none. */
    private @NonNull Clock clock(UUID sessionId, @Nullable UUID clockId) {
        if (clockId == null) {
            throw Errors.badRequest(ID_REQUIRED);
        }
        return clocks.findIn(sessionId, clockId).orElseThrow(() -> Errors.notFound("Clock not found"));
    }
}
