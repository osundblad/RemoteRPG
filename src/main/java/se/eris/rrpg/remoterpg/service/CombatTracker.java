package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.dice.DiceNotation;
import se.eris.rrpg.remoterpg.domain.Combat;
import se.eris.rrpg.remoterpg.domain.CampaignState;
import se.eris.rrpg.remoterpg.domain.CombatDeck;
import se.eris.rrpg.remoterpg.domain.CombatEntry;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenState;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.ActNowCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.ChooseCardCommand;
import se.eris.rrpg.remoterpg.dto.CombatDto;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand;
import se.eris.rrpg.remoterpg.dto.CombatEntryCommand;
import se.eris.rrpg.remoterpg.dto.CombatLogLine;
import se.eris.rrpg.remoterpg.dto.EntryCommand;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.GroupEntriesCommand;
import se.eris.rrpg.remoterpg.dto.KeepCardCommand;
import se.eris.rrpg.remoterpg.dto.MapDto;
import se.eris.rrpg.remoterpg.dto.MoveEntryCommand;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.RollInitiativeCommand;
import se.eris.rrpg.remoterpg.dto.SetInitiativeCommand;
import se.eris.rrpg.remoterpg.dto.SplitEntryCommand;
import se.eris.rrpg.remoterpg.dto.StateEndedDto;
import se.eris.rrpg.remoterpg.dto.SwapEntriesCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.CampaignRows;
import se.eris.rrpg.remoterpg.store.JsonColumn;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.Stored;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.function.Predicate;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * The fights on the maps of a campaign that uses initiative (see {@link Combat}): who acts when, and whose turn it is.
 * A fight counts its rounds with the map's turns ({@link TurnTracker}), so the states on the PCs and NPCs count down
 * at each new round as they do without one, and it keeps the tokens' acted marks: a PC/NPC is marked once its turn is
 * over, and the marks are cleared at a new round. Each round moves the campaign's in-game time on by the length of a
 * round ({@link TimeKeeper}), the first one too; Previous back into the round before takes it back.
 * <p>
 * The GM may do anything with a fight. A player rolls or types their own PCs' values while they are gathered, ends
 * their own turn, and holds and acts with their own entries; an entry is a player's when they control all of its
 * PCs. Every check is made here.
 */
@Service
@Transactional
public class CombatTracker {

    /** The most entries a fight may have: every token a map may have, and free entries. */
    static final int MAX_ENTRIES = 600;
    /** The longest name of a free entry. */
    static final int MAX_LABEL = 100;
    /** The label of the rolls in the dice log. */
    static final String ROLL_LABEL = "Initiative";
    /** The longest name a roll in the dice log gives an entry. */
    private static final int MAX_ROLL_NAME = 80;
    /** Why an extra turn is refused what only a PC/NPC's own entry does. */
    static final String EXTRA_TURN = "An extra turn goes with its PC/NPC's own entry: do that with its own";
    /** Why a command without an entry's id is refused. */
    private static final String ENTRY_REQUIRED = "Entry id is required";

    private final BoardAccess access;
    private final GameMapRepository maps;
    private final TokenRepository tokens;
    private final GameSessionRepository sessions;
    private final ParticipantRepository participants;
    private final TurnTracker turns;
    /** The campaign's tokens, and their characters' descriptions. */
    private final TokenCache tokenCache;
    private final SheetCampaigns sheetCampaigns;
    private final InitiativeRolls rolls;
    private final ApplicationEventPublisher publisher;
    private final FightLog fightLog;
    private final FightHistory history;
    private final PlayState state;
    /** The in-game time, which each round moves on. */
    private final TimeKeeper time;
    /** What the players see of a map, which decides what they learn of the fight on it. */
    private final FogService fog;

    CombatTracker(BoardAccess access, GameMapRepository maps, TokenRepository tokens,
                  GameSessionRepository sessions, ParticipantRepository participants, TurnTracker turns,
                  TokenCache tokenCache, SheetCampaigns sheetCampaigns, InitiativeRolls rolls,
                  ApplicationEventPublisher publisher, FightLog fightLog, FightHistory history,
                  PlayState state, TimeKeeper time, FogService fog) {
        this.access = access;
        this.fog = fog;
        this.time = time;
        this.maps = maps;
        this.tokens = tokens;
        this.sessions = sessions;
        this.participants = participants;
        this.turns = turns;
        this.tokenCache = tokenCache;
        this.sheetCampaigns = sheetCampaigns;
        this.rolls = rolls;
        this.publisher = publisher;
        this.fightLog = fightLog;
        this.history = history;
        this.state = state;
    }

    /** Maps that are gone: what is kept in memory of the fights on them goes too. */
    void forgetMaps(Collection<UUID> mapIds) {
        history.forget(mapIds);
        fightLog.forget(mapIds);
    }

    /**
     * What a command did: the events to send, in order (the map, the tokens whose acted marks or states changed, the
     * fight, the states that ran out, the lines added to the fight's log), and the rolls it made, for the dice log; a
     * roll of NPCs whose values the GM keeps, or of NPCs the players do not see, is hidden.
     */
    public record Change(List<BoardEvent> events, List<RollDto> rolls) {
    }

    /**
     * Starts a fight on the map (GM), in a campaign that uses initiative: turns on the map's turns at round 1, clears
     * the acted marks and rolls what the server rolls (the NPCs, and the PCs unless their players roll). Once every
     * entry has a value the first round starts.
     */
    public Change start(ParticipantPrincipal actor, UUID sessionId, UUID mapId, CombatEntriesCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        InitiativeRules rules = sessions.require(sessionId).getRules().initiative();
        if (rules == null) {
            throw Errors.badRequest("The campaign does not use initiative: turn it on in the campaign's settings");
        }
        if (map.getCombat() != null) {
            throw Errors.conflict("A fight is going on on this map already");
        }
        map.setCombat(new Combat());
        Fight fight = new Fight(actor, map, rules);
        fight.fresh = true;
        List<CombatEntry> added = fight.newEntries(cmd);
        if (added.isEmpty()) {
            throw Errors.badRequest("A fight needs someone in it");
        }
        fight.combat.getEntries().addAll(added);
        map.setTurnsEnabled(true);
        map.setTurn(1);
        // In round 1, not the round an earlier fight on the map ended in
        fight.log("The fight starts", false);
        fight.mapChanged = true;
        fight.rounds = 1;
        fight.touched(turns.resetActed(map));
        fight.gather(added);
        fight.order.sort(fight.combat.getEntries());
        fight.beginIfGathered();
        return fight.finish();
    }

    /**
     * Ends the fight on the map (GM). The map keeps its turns on, and the PCs and NPCs their acted marks; states that
     * counted down on an entry's turns count on their own from now. The fight's log and its turns for Previous are
     * gone.
     */
    public Change end(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        Fight fight = fight(actor, sessionId, mapId, true);
        fight.forgetTurnsOf(fight.combat.getEntries(), e -> !fight.hiddenFromPlayers(e));
        fight.map.setCombat(null);
        return fight.finish();
    }

    /**
     * Rolls the values of entries, or draws their cards: a player those of their own PCs that have none yet, when the
     * players roll; the GM any, or every entry of PCs/NPCs without one ({@code rest}). An entry rolled while the fight
     * runs takes its place.
     */
    public Change roll(ParticipantPrincipal actor, UUID sessionId, UUID mapId, RollInitiativeCommand cmd) {
        Fight fight = fight(actor, sessionId, mapId, false);
        if (fight.rules.value() == InitiativeRules.ValueFrom.TYPED) {
            throw Errors.badRequest("The values are typed in this campaign");
        }
        if (cmd == null) {
            throw Errors.badRequest("Entries are required");
        }
        List<CombatEntry> which;
        if (cmd.rollsTheRest()) {
            fight.requireGm("Only the game master rolls for the rest");
            which = fight.combat.getEntries().stream().filter(e -> !e.isFree() && e.getValue() == null).toList();
            if (which.isEmpty()) {
                throw Errors.badRequest("Every PC and NPC has a value");
            }
        } else {
            if (cmd.entryIds() == null || cmd.entryIds().isEmpty()) {
                throw Errors.badRequest("Entries are required");
            }
            which = cmd.entryIds().stream().distinct().map(fight::entry).toList();
            for (CombatEntry e : which) {
                if (e.isFree()) {
                    throw Errors.badRequest("A free entry's value is typed");
                }
                if (!actor.isGm()) {
                    fight.requireControls(e, "You can only roll for your own PCs");
                    if (!fight.rules.playersRoll()) {
                        throw Errors.forbidden("The game master rolls the values");
                    }
                    if (e.getValue() != null) {
                        throw Errors.badRequest("It has a value already");
                    }
                }
            }
        }
        which.forEach(fight::reroll);
        which.forEach(fight::placed);
        fight.beginIfGathered();
        return fight.finish();
    }

    /**
     * Types an entry's value: the GM any entry's at any time (null takes it away), and its card goes back into the
     * deck; a player that of their own PCs while the values are gathered, when the players roll their own and it has
     * none yet, unless the values are drawn. The entry takes its place.
     */
    public Change setValue(ParticipantPrincipal actor, UUID sessionId, UUID mapId, @Nullable SetInitiativeCommand cmd) {
        Fight fight = fight(actor, sessionId, mapId, false);
        CombatEntry entry = fight.entry(cmd);
        if (!actor.isGm()) {
            fight.requireControls(entry, "You can only give your own PCs a value");
            if (!fight.rules.playersRoll()) {
                throw Errors.forbidden("The game master gives the values");
            }
            if (fight.rules.cards()) {
                throw Errors.badRequest("The cards are drawn: nobody picks their own");
            }
            if (fight.combat.getStage() != Combat.Stage.GATHERING) {
                throw Errors.badRequest("The values have been gathered");
            }
            if (entry.getValue() != null) {
                throw Errors.badRequest("It has a value already");
            }
            if (cmd.value() == null) {
                throw Errors.badRequest("A value is required");
            }
        }
        if (cmd.value() != null) {
            requireValue(cmd.value());
        }
        fight.releaseCard(entry);
        if (cmd.value() == null) {
            entry.clearValue();
        } else {
            fight.typed(entry, cmd.value());
        }
        fight.placed(entry);
        fight.beginIfGathered();
        return fight.finish();
    }

    /** Starts the round before every value is in (GM): the entries without one go last. */
    public Change begin(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        Fight fight = fight(actor, sessionId, mapId, true);
        if (fight.combat.getStage() != Combat.Stage.GATHERING) {
            throw Errors.badRequest("The round has started already");
        }
        fight.recordTurn();
        fight.beginRound(true);
        return fight.finish();
    }

    /**
     * Ends the turn under way (Next): the GM's, or a player's own. With an entry id it ends only that entry's turn, so
     * two pressing Next at once move on once. The next entry still to act gets the turn; those whose PCs/NPCs are all
     * in a state that keeps them from acting are passed over. After the last turn the round is over, and the next
     * starts by itself when the rules say so.
     */
    public Change next(ParticipantPrincipal actor, UUID sessionId, UUID mapId, CombatEntryCommand cmd) {
        Fight fight = fight(actor, sessionId, mapId, false);
        CombatEntry current = fight.turnOf(cmd);
        fight.requireControls(current, "You can only end your own turn");
        fight.recordTurn();
        current.setActed(true);
        fight.turnEnds(current);
        fight.markActed(current);
        fight.advance(fight.indexOf(current));
        if (fight.combat.getStage() == Combat.Stage.ROUND_OVER && fight.rules.roundStartsItself()) {
            fight.newRound();
        }
        return fight.finish();
    }

    /**
     * Goes back one turn (GM), also into the round before: what the last turn change (Next, Hold, New round, acting
     * now, waiting, starting the round) did is put back, the fight as it was and the round, and the states and acted
     * marks of the tokens that are as the turn left them (one changed since keeps its own). When the fight has changed
     * otherwise since, or the server has restarted, the entry that acted last before the current one, within the round,
     * gets the turn again, and is no longer marked as having acted; between rounds it is the round's last.
     */
    public Change previous(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        Fight fight = fight(actor, sessionId, mapId, true);
        Combat combat = fight.combat;
        FightHistory.Step step = history.last(mapId).orElse(null);
        if (step != null && step.combatAfter().equals(JsonColumn.COMBAT.write(combat))
                && step.roundAfter() == fight.map.getTurn()) {
            fight.undo(step);
            state.afterCommit(() -> history.drop(mapId, step));
            return fight.finish();
        }
        if (step != null) {
            state.afterCommit(() -> history.clear(mapId));
        }
        if (combat.getStage() == Combat.Stage.GATHERING) {
            throw Errors.badRequest("The round has not started yet");
        }
        List<CombatEntry> entries = combat.getEntries();
        int from = combat.currentEntry().map(fight::indexOf).orElse(entries.size());
        for (int i = from - 1; i >= 0; i--) {
            CombatEntry entry = entries.get(i);
            if (entry.isActed() && !entry.isPassed()) {
                entry.setActed(false);
                fight.markActed(entry);
                combat.setCurrent(entry.getId());
                combat.setStage(Combat.Stage.RUNNING);
                fight.log("Back to %s's turn", entry);
                return fight.finish();
            }
        }
        throw Errors.badRequest("This is the round's first turn");
    }

    /**
     * Starts the next round (GM): the map's turn counts on, the states that last turns count down and the acted marks
     * are cleared, as a new turn does without a fight. With values decided every round they are gathered again;
     * else the round starts at the top.
     */
    public Change newRound(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        Fight fight = fight(actor, sessionId, mapId, true);
        if (fight.combat.getStage() == Combat.Stage.GATHERING) {
            throw Errors.badRequest("The round has not started yet");
        }
        fight.recordTurn();
        fight.newRound();
        return fight.finish();
    }

    /** Moves an entry to just before another, or to the end (GM). Its value stays, and so does whose turn it is. */
    public Change move(ParticipantPrincipal actor, UUID sessionId, UUID mapId, @Nullable MoveEntryCommand cmd) {
        Fight fight = fight(actor, sessionId, mapId, true);
        CombatEntry entry = fight.entry(cmd);
        List<CombatEntry> entries = fight.combat.getEntries();
        if (cmd.before() == null) {
            entries.remove(entry);
            entries.add(entry);
        } else {
            CombatEntry before = fight.entry(cmd.before());
            if (before != entry) {
                entries.remove(entry);
                entries.add(entries.indexOf(before), entry);
            }
        }
        return fight.finish();
    }

    /** The entry whose turn it is holds its action (GM, or its player): it acts later, when it chooses. */
    public Change hold(ParticipantPrincipal actor, UUID sessionId, UUID mapId, CombatEntryCommand cmd) {
        Fight fight = fight(actor, sessionId, mapId, false);
        CombatEntry current = fight.turnOf(cmd);
        fight.requireControls(current, "You can only hold your own turn");
        fight.recordTurn();
        current.setHeld(true);
        fight.log("%s holds", current);
        fight.advance(fight.indexOf(current));
        return fight.finish();
    }

    /**
     * An entry acts now: a held one (GM, or its player), or any other that is not having its turn (GM), such as one
     * that joined after its place had passed. Now, it interrupts the turn under way, which carries on after it;
     * {@code after}, it acts next. Between rounds it acts last in the round, and keeps that place.
     */
    public Change actNow(ParticipantPrincipal actor, UUID sessionId, UUID mapId, @Nullable ActNowCommand cmd) {
        Fight fight = fight(actor, sessionId, mapId, false);
        Combat combat = fight.combat;
        CombatEntry entry = fight.entry(cmd);
        if (entry.isHeld()) {
            fight.requireControls(entry, "You can only act with your own PCs");
        } else {
            fight.requireGm("Only the game master lets an entry act out of turn");
        }
        if (combat.getStage() == Combat.Stage.GATHERING) {
            throw Errors.badRequest("The round has not started yet");
        }
        if (entry.getId().equals(combat.getCurrent())) {
            throw Errors.badRequest("It is its turn already");
        }
        fight.recordTurn();
        fight.log(cmd.isAfter() ? "%s acts after this turn" : "%s acts now", entry);
        entry.setHeld(false);
        entry.setActed(false);
        entry.setPassed(false);
        fight.markActed(entry);
        List<CombatEntry> entries = combat.getEntries();
        entries.remove(entry);
        CombatEntry current = combat.currentEntry().orElse(null);
        if (current == null) {
            entries.add(entry);
            combat.setCurrent(entry.getId());
            combat.setStage(Combat.Stage.RUNNING);
            fight.turnStarts(entry);
        } else if (cmd.isAfter()) {
            entries.add(entries.indexOf(current) + 1, entry);
        } else {
            entries.add(entries.indexOf(current), entry);
            combat.setCurrent(entry.getId());
            fight.turnStarts(entry);
        }
        return fight.finish();
    }

    /**
     * Adds entries to the fight (GM), PCs/NPCs that join it or free entries. They get their values as at the start
     * and take their places; one whose place has passed this round acts from the next (or when the GM lets it act now).
     */
    public Change add(ParticipantPrincipal actor, UUID sessionId, UUID mapId, CombatEntriesCommand cmd) {
        Fight fight = fight(actor, sessionId, mapId, true);
        List<CombatEntry> added = fight.newEntries(cmd);
        fight.combat.getEntries().addAll(added);
        added.forEach(e -> fight.log("%s joins the fight", e));
        fight.gather(added).forEach(fight::placed);
        fight.beginIfGathered();
        return fight.finish();
    }

    /** Takes an entry out of the fight (GM); when it is its turn, the turn passes on. Its tokens stay on the map. */
    public Change remove(ParticipantPrincipal actor, UUID sessionId, UUID mapId, @Nullable CombatEntryCommand cmd) {
        Fight fight = fight(actor, sessionId, mapId, true);
        CombatEntry entry = fight.entry(cmd);
        fight.log("%s leaves the fight", entry);
        fight.leave(entry, !fight.hiddenFromPlayers(entry));
        return fight.finish();
    }

    /**
     * Puts the PCs/NPCs of several entries in the first of them (GM): they share its value and its turns. When it was
     * the turn of one of the others, it is the first's; their extra turns are gone, and their cards back in the deck.
     */
    public Change group(ParticipantPrincipal actor, UUID sessionId, UUID mapId, GroupEntriesCommand cmd) {
        Fight fight = fight(actor, sessionId, mapId, true);
        if (cmd == null || cmd.entryIds() == null) {
            throw Errors.badRequest("Entries are required");
        }
        List<CombatEntry> grouped = cmd.entryIds().stream().distinct().map(fight::entry).toList();
        if (grouped.size() < 2) {
            throw Errors.badRequest("Group at least two entries");
        }
        if (grouped.stream().anyMatch(CombatEntry::isFree)) {
            throw Errors.badRequest("A free entry cannot be grouped");
        }
        if (grouped.stream().anyMatch(CombatEntry::isExtra)) {
            throw Errors.badRequest(EXTRA_TURN);
        }
        // The one the group's value comes from (see Fight#first) keeps its value and place
        Token by = fight.first(grouped.stream().flatMap(e -> e.getTokens().stream()).toList());
        CombatEntry first = grouped.stream().filter(e -> by != null && e.getTokens().contains(by.getId())).findFirst()
                .orElse(grouped.getFirst());
        Combat combat = fight.combat;
        for (CombatEntry other : grouped.stream().filter(e -> e != first).toList()) {
            first.getTokens().addAll(other.getTokens());
            List<CombatEntry> gone = new ArrayList<>(combat.extrasOf(other));
            gone.add(other);
            for (CombatEntry g : gone) {
                if (g.getId().equals(combat.getCurrent())) {
                    combat.setCurrent(first.getId());
                }
                fight.releaseCard(g);
                combat.getEntries().remove(g);
            }
        }
        fight.followed(first);
        fight.markActed(first);
        return fight.finish();
    }

    /**
     * Takes PCs/NPCs out of their entry into one of their own (GM), with the same value, right after it; when the
     * values are drawn, it draws a card of its own and takes its place. The entry keeps at least one of its own, and
     * its extra turns keep the same; the new one has none until its values are gathered again. When the players know of
     * those taken out and of none of the others, it is the others that get an entry of their own: the players' stays as
     * it was, or they would see that there were others in it. On a map hidden from them it goes by whom they know of
     * once it is shown.
     */
    public Change split(ParticipantPrincipal actor, UUID sessionId, UUID mapId, @Nullable SplitEntryCommand cmd) {
        Fight fight = fight(actor, sessionId, mapId, true);
        CombatEntry entry = fight.entry(cmd);
        if (entry.isExtra()) {
            throw Errors.badRequest(EXTRA_TURN);
        }
        Set<UUID> taken = cmd.tokenIds() == null ? Set.of() : new LinkedHashSet<>(cmd.tokenIds());
        if (taken.isEmpty() || !entry.getTokens().containsAll(taken)) {
            throw Errors.badRequest("Choose PCs/NPCs of the entry to take out of it");
        }
        if (taken.size() == entry.getTokens().size()) {
            throw Errors.badRequest("An entry keeps at least one of its PCs/NPCs");
        }
        Set<UUID> others = new LinkedHashSet<>(entry.getTokens());
        others.removeAll(taken);
        if (fight.knowAnyOnceShown(taken) && !fight.knowAnyOnceShown(others)) {
            taken = others;
        }
        CombatEntry split = entry.copy();
        split.setId(UUID.randomUUID());
        split.setTokens(new ArrayList<>(taken));
        split.setKeepCard(false);
        if (!split.getTokens().getFirst().equals(entry.getTokens().getFirst())) {
            split.setProblem(null); // that of another's sheet
        }
        takeOut(entry, taken);
        fight.followed(entry);
        List<CombatEntry> entries = fight.combat.getEntries();
        entries.add(entries.indexOf(entry) + 1, split);
        if (split.getCard() != null) {
            split.clearValue();
            if (!fight.playersRoll(split)) {
                fight.roll(split);
            }
            fight.placed(split);
        }
        return fight.finish();
    }

    /**
     * Takes PCs/NPCs out of the entry. The problem with its value was with the sheet of its first one, so it goes with
     * that one: the players may not know of it.
     */
    private static void takeOut(CombatEntry entry, Set<UUID> taken) {
        if (taken.contains(entry.getTokens().getFirst())) {
            entry.setProblem(null);
        }
        entry.getTokens().removeAll(taken);
    }

    /**
     * The entry whose turn it is waits (its player, or the GM), when the rules let it: it swaps its value, or card,
     * with an entry still to act after it that has not waited this round, which cannot refuse; the two swap places,
     * and the other has the turn. With an entry id ({@code entryId}) only that entry's turn is waited.
     */
    public Change swap(ParticipantPrincipal actor, UUID sessionId, UUID mapId, SwapEntriesCommand cmd) {
        Fight fight = fight(actor, sessionId, mapId, false);
        if (!fight.rules.swap()) {
            throw Errors.badRequest("The rules do not let an entry wait");
        }
        if (cmd == null) {
            throw Errors.badRequest(ENTRY_REQUIRED);
        }
        CombatEntry current = fight.turnOf(new CombatEntryCommand(cmd.entryId()));
        fight.requireControls(current, "You can only wait on your own turn");
        CombatEntry other = fight.entry(cmd.with());
        if (other == current) {
            throw Errors.badRequest("Swap with another entry");
        }
        if (!other.isWaiting() || fight.indexOf(other) < fight.indexOf(current)) {
            throw Errors.badRequest("Swap only with an entry still to act after this turn");
        }
        if (other.isWaited()) {
            throw Errors.badRequest("It has waited this round already");
        }
        if (other.getValue() == null) {
            throw Errors.badRequest("It has no value to swap yet");
        }
        fight.recordTurn();
        fight.log("%s waits: %s acts first", current, other);
        CombatEntry was = current.copy();
        current.setValue(other.getValue());
        current.setCard(other.getCard());
        current.setTies(other.getTies());
        current.setTieRoll(other.getTieRoll());
        current.setProblem(null); // each was with the sheet of the one it was rolled for
        other.setValue(was.getValue());
        other.setCard(was.getCard());
        other.setTies(was.getTies());
        other.setTieRoll(was.getTieRoll());
        other.setProblem(null);
        current.setWaited(true);
        List<CombatEntry> entries = fight.combat.getEntries();
        int at = entries.indexOf(current);
        entries.set(entries.indexOf(other), current);
        entries.set(at, other);
        fight.combat.setCurrent(other.getId());
        fight.turnStarts(other);
        return fight.finish();
    }

    /**
     * Gives an entry the card of the deck the GM chooses, such as card 1 for an ambusher. An entry holding that card
     * gets the entry's own card in exchange, or draws another when it had none; else the card is taken from the
     * deck, and the entry's own put back in it. The entries take their places.
     */
    public Change chooseCard(ParticipantPrincipal actor, UUID sessionId, UUID mapId, @Nullable ChooseCardCommand cmd) {
        Fight fight = fight(actor, sessionId, mapId, true);
        if (!fight.rules.cards()) {
            throw Errors.badRequest("The values are not drawn from cards in this campaign");
        }
        CombatEntry entry = fight.entry(cmd);
        Integer card = cmd.card();
        if (!InitiativeCards.valid(fight.rules.deck(), card)) {
            throw Errors.badRequest("The deck has no such card");
        }
        if (card.equals(entry.getCard())) {
            return fight.finish();
        }
        CombatEntry holder = fight.combat.getEntries().stream().filter(e -> card.equals(e.getCard())).findFirst()
                .orElse(null);
        Integer own = entry.getCard();
        if (holder == null) {
            fight.releaseCard(entry);
            InitiativeCards.take(fight.deck(), card);
            fight.giveCard(entry, card);
        } else if (own != null) {
            fight.giveCard(holder, own);
            fight.giveCard(entry, card);
        } else {
            holder.clearValue();
            fight.giveCard(entry, card);
            if (!fight.playersRoll(holder)) {
                fight.roll(holder);
            }
        }
        fight.placed(entry);
        if (holder != null) {
            fight.placed(holder);
        }
        fight.beginIfGathered();
        return fight.finish();
    }

    /**
     * An entry keeps its card for the next round rather than drawing one, or no longer does (its player, or the GM),
     * when the rules let it (Dragonbane's Veteran): cards drawn every round. It is kept once, at the next round.
     */
    public Change keepCard(ParticipantPrincipal actor, UUID sessionId, UUID mapId, @Nullable KeepCardCommand cmd) {
        Fight fight = fight(actor, sessionId, mapId, false);
        if (!fight.rules.cardsKept()) {
            throw Errors.badRequest("The rules do not let a card be kept for the next round");
        }
        CombatEntry entry = fight.entry(cmd);
        fight.requireControls(entry, "You can only keep your own PCs' cards");
        if (cmd.isKeep() && entry.getCard() == null) {
            throw Errors.badRequest("It has no card to keep");
        }
        entry.setKeepCard(cmd.isKeep());
        return fight.finish();
    }

    /**
     * In the transaction that deletes it: a deleted token leaves the fight on its map, and so do its entries when it
     * was their last PC/NPC (the turn passes on when it was theirs); {@code playersKnew} whether the players knew of it.
     * The change goes out once that transaction commits ({@link CombatChanged}).
     */
    void tokenRemoved(GameMap map, UUID tokenId, boolean playersKnew) {
        Combat combat = map.getCombat();
        List<CombatEntry> withToken = combat == null ? List.of() : combat.entriesOf(tokenId);
        if (withToken.isEmpty()) {
            return;
        }
        Fight fight = new Fight(null, map, rulesOf(map.getSessionId()));
        withToken.forEach(e -> takeOut(e, Set.of(tokenId)));
        for (CombatEntry entry : withToken) {
            if (entry.getTokens().isEmpty() && combat.getEntries().contains(entry)) {
                fight.leave(entry, playersKnew);
            }
        }
        publisher.publishEvent(new CombatChanged(map.getSessionId(), fight.finish().events()));
    }

    /**
     * In the transaction that reveals an NPC, or hides it again: the players learn of it in the fight, or forget it,
     * once that transaction commits ({@link CombatChanged}).
     */
    void tokenRevealed(GameMap map, UUID tokenId) {
        Combat combat = map.getCombat();
        if (combat != null && combat.entryOf(tokenId).isPresent()) {
            publisher.publishEvent(new CombatChanged(map.getSessionId(),
                    List.of(event(map, rulesOf(map.getSessionId()), false))));
        }
    }

    /** The fight on a map as everybody gets it on a board load, for the GM; null when there is none. */
    static @Nullable CombatDto dto(GameMap map, List<TokenDto> onMap, @Nullable InitiativeRules rules) {
        Combat combat = map.getCombat();
        if (combat == null) {
            return null;
        }
        InitiativeRules shown = rules == null ? InitiativeRules.DEFAULT : rules;
        Integer cardsLeft = null;
        if (shown.cards()) {
            CombatDeck deck = combat.getDeck();
            cardsLeft = deck != null && deck.getKind() == shown.deck() ? deck.getLeft().size()
                    : InitiativeCards.size(shown.deck()) - (int) combat.getEntries().stream()
                    .filter(e -> InitiativeCards.valid(shown.deck(), e.getCard())).count();
        }
        return CombatDto.of(combat, onMap.stream().collect(Collectors.toMap(TokenDto::id,
                Function.identity(), (a, _) -> a)), shown.npcValuesGmOnly(), cardsLeft);
    }

    /**
     * The fight on the map as the players see it now (see {@link CombatDto#forPlayers}), as last committed, whatever
     * the transaction under way changed; empty when there is none, or they do not know the map. Worked out once per
     * committed state of the campaign.
     */
    @Transactional(propagation = Propagation.SUPPORTS)
    public Optional<CombatDto> playersFight(UUID mapId) {
        UUID sessionId = state.campaignOf(Kinds.GAME_MAP, mapId);
        CampaignRows rows = state.committed(sessionId);
        if (rows == null) {
            return Optional.empty();
        }
        return rows.view(new PlayersFight(mapId), () -> {
            Stored map = rows.get(Kinds.GAME_MAP, mapId);
            Stored campaign = rows.get(Kinds.GAME_SESSION, sessionId);
            GameMap committed = map == null ? null : Kinds.GAME_MAP.toEntity().apply(map);
            if (campaign == null || committed == null || !committed.isRevealed() || committed.getCombat() == null) {
                return Optional.empty();
            }
            return Optional.of(dto(committed, tokenCache.committedOnMap(sessionId, mapId),
                    Kinds.GAME_SESSION.toEntity().apply(campaign).getRules().initiative())
                    .forPlayers(fog.context(mapId)));
        });
    }

    /** The campaign's maps with a fight, as last committed. */
    public List<UUID> mapsWithAFight(UUID sessionId) {
        CampaignRows rows = state.committed(sessionId);
        return rows == null ? List.of() : rows.all(Kinds.GAME_MAP).map(Kinds.GAME_MAP.toEntity())
                .filter(map -> map.getCombat() != null).map(GameMap::getId).toList();
    }

    /** The players' fight on a map, kept with each committed state of its campaign. */
    private record PlayersFight(UUID mapId) {
    }

    private BoardEvent event(GameMap map, InitiativeRules rules, boolean starts) {
        return BoardEvent.combatUpdated(map.getId(),
                dto(map, tokenCache.onMap(map.getSessionId(), map.getId()), rules), !starts);
    }

    private InitiativeRules rulesOf(UUID sessionId) {
        return sessions.require(sessionId).getRules().initiativeOrDefault();
    }

    /**
     * The fight on the map, for a command of the GM ({@code gm}) or of anybody who may see the map. A campaign that
     * no longer uses initiative goes on with its fights by the default rules.
     */
    private @NonNull Fight fight(ParticipantPrincipal actor, UUID sessionId, UUID mapId, boolean gm) {
        GameMap map = gm ? access.gmMap(actor, sessionId, mapId) : access.mapFor(actor, sessionId, mapId);
        if (map.getCombat() == null) {
            throw Errors.badRequest("There is no fight on this map");
        }
        return new Fight(actor, map, rulesOf(sessionId));
    }

    private static void requireValue(int value) {
        if (!BoardValidation.within(value, InitiativeRolls.MAX_VALUE)) {
            throw Errors.badRequest("A value is from -%d to %d".formatted(InitiativeRolls.MAX_VALUE,
                    InitiativeRolls.MAX_VALUE));
        }
    }

    /** One command's work on a fight: the map, its fight and tokens, the rules, and what it changed. */
    private final class Fight {

        /** Who gave the command; null for a change that follows from another command (a token deleted). */
        final @Nullable ParticipantPrincipal actor;
        final GameMap map;
        final Combat combat;
        final InitiativeRules rules;
        final CombatOrder order;
        /** The map's tokens, as this transaction has them. */
        final Map<UUID, Token> onMap = new LinkedHashMap<>();
        /** The campaign's states that keep a PC/NPC from acting. */
        final Set<UUID> noAction;
        /** The tokens whose acted marks or states changed. */
        final Set<UUID> touched = new LinkedHashSet<>();
        /** Tokens that changed in a way only the GMs see. */
        private final Set<UUID> touchedForGms = new LinkedHashSet<>();
        /** The rolls made, by what was rolled and whether they are hidden. */
        final Map<RollKey, List<RollDto.PcRoll>> rolled = new LinkedHashMap<>();
        /** The states that ran out. */
        final List<StateEndedDto> ended = new ArrayList<>();
        /** The lines for the fight's log. */
        final List<CombatLogLine> log = new ArrayList<>();
        boolean mapChanged;
        /** How many rounds began (less those taken back), which move the in-game time on (see {@link TimeKeeper}). */
        int rounds;
        /** The fight starts: its log and turns for Previous start anew. */
        boolean fresh;
        private SheetCampaign campaign;
        /** The campaign's states by id, read when first needed. */
        private Map<UUID, CampaignState> states;
        /** The fight, the round and the tokens before a turn change, for Previous; null when it is none. */
        private @Nullable String combatBefore;
        private int roundBefore;
        private Map<UUID, FightHistory.TokenSnap> tokensBefore;

        Fight(@Nullable ParticipantPrincipal actor, GameMap map, InitiativeRules rules) {
            this.actor = actor;
            this.map = map;
            this.combat = map.getCombat();
            this.rules = rules;
            tokens.findByMapIdOrderByCreatedAt(map.getId()).forEach(t -> onMap.put(t.getId(), t));
            this.noAction = turns.noActionStates(map);
            this.order = new CombatOrder(rules, this::hasPc);
        }

        /** What the sheets are read against, loaded once for the command. */
        SheetCampaign campaign() {
            if (campaign == null) {
                campaign = sheetCampaigns.load(map.getSessionId());
            }
            return campaign;
        }

        /**
         * A line for the fight's log, in this round; {@code gmOnly} when the players may not know of it, as they may
         * of nothing on a map hidden from them.
         */
        void log(String text, boolean gmOnly) {
            log.add(new CombatLogLine(Instant.now(), map.getTurn(), text, gmOnly || !map.isRevealed()));
        }

        /**
         * A line for the fight's log about entries, whose names go in {@code text} in order: the GM's, with every name,
         * when the players do not know of one of them; else everybody's, naming the PCs/NPCs the players know of.
         */
        void log(String text, CombatEntry... about) {
            boolean gmOnly = Stream.of(about).anyMatch(this::hiddenFromPlayers);
            log(text.formatted(Stream.of(about).map(e -> e.isFree() ? e.getLabel() : name(e, gmOnly)).toArray()),
                    gmOnly);
        }

        /** Whether the players know of the PC/NPC now, as the board shows it to them. */
        private boolean known(Token token) {
            return fog.playersKnow(map, token);
        }

        /**
         * Whether the players do not know of the entry: a hidden free entry, one of NPCs they do not see, or any on a
         * map hidden from them.
         */
        boolean hiddenFromPlayers(CombatEntry entry) {
            return !fog.playersKnow(map, entry, onMap.values());
        }

        /** The campaign's states by id. */
        private Map<UUID, CampaignState> states() {
            if (states == null) {
                states = turns.statesById(map);
            }
            return states;
        }

        /**
         * The turns a token's state counts down at: those of the entry it was set to count on, while the fight has it;
         * else, for a state that counts at a turn, those of the token's own entry, while it is in the fight. Null: at
         * the new round.
         */
        private @Nullable Clock clock(Token token, TokenState state) {
            CampaignState campaignState = states().get(state.getStateId());
            CampaignState.CountsAt at = campaignState == null ? CampaignState.CountsAt.NEW_ROUND
                    : campaignState.getCountsAt();
            if (state.getTurnOf() != null) {
                CombatEntry of = combat.entry(state.getTurnOf()).orElse(null);
                if (of != null) {
                    return new Clock(of, at == CampaignState.CountsAt.TURN_START);
                }
            }
            if (at == CampaignState.CountsAt.NEW_ROUND) {
                return null;
            }
            return combat.entryOf(token.getId()).map(own -> new Clock(own, at == CampaignState.CountsAt.TURN_START))
                    .orElse(null);
        }

        /**
         * Whether a token's state counts down at the new round: one that counts at the new round, and one that counts
         * at a turn that did not start (or end) this round, so that each counts once a round.
         */
        boolean countsAtNewRound(Token token, TokenState state) {
            Clock clock = clock(token, state);
            return clock == null || (clock.atStart() ? !clock.entry().isStarted() : !clock.entry().isEnded());
        }

        /** The entry's turn starts: the states that count down as it does, once a round. */
        void turnStarts(CombatEntry entry) {
            if (!entry.isStarted()) {
                entry.setStarted(true);
                countTurn(entry, true);
            }
        }

        /** The entry's turn ends: the states that count down as it does, once a round. */
        void turnEnds(CombatEntry entry) {
            if (!entry.isEnded()) {
                entry.setEnded(true);
                countTurn(entry, false);
            }
        }

        /** Counts down the states of the map's tokens whose clock is the start ({@code atStart}) or end of the turn. */
        private void countTurn(CombatEntry entry, boolean atStart) {
            if (!map.isStatesEnabled()) {
                return;
            }
            for (Token token : onMap.values()) {
                boolean changed = TurnTracker.countDown(token, s -> {
                    Clock clock = clock(token, s);
                    return clock != null && clock.entry() == entry && clock.atStart() == atStart;
                }, ended);
                if (changed) {
                    tokens.save(token);
                    touched.add(token.getId());
                    combat.entriesOf(token.getId()).forEach(this::markActed);
                }
            }
        }

        /**
         * States set to count on any of these entries' turns count on their own from now. The players had no turns to
         * count on of those that are not {@code known} to them, so they are not told of that.
         */
        void forgetTurnsOf(List<CombatEntry> entries, Predicate<CombatEntry> known) {
            Map<UUID, CombatEntry> byId = entries.stream()
                    .collect(Collectors.toMap(CombatEntry::getId, Function.identity()));
            for (Token token : onMap.values()) {
                boolean changed = false;
                for (TokenState s : token.getStates()) {
                    CombatEntry entry = s.getTurnOf() == null ? null : byId.get(s.getTurnOf());
                    if (entry != null) {
                        s.setTurnOf(null);
                        changed = true;
                        (known.test(entry) ? touched : touchedForGms).add(token.getId());
                    }
                }
                if (changed) {
                    tokens.save(token);
                }
            }
        }

        /** Notes the fight, the round and the tokens as they are, before a turn change, for Previous. */
        void recordTurn() {
            combatBefore = JsonColumn.COMBAT.write(combat);
            roundBefore = map.getTurn();
            tokensBefore = snaps();
        }

        /** The map's tokens' states and acted marks as they are. */
        private Map<UUID, FightHistory.TokenSnap> snaps() {
            Map<UUID, FightHistory.TokenSnap> snaps = new HashMap<>();
            onMap.forEach((id, t) -> snaps.put(id, snap(t)));
            return snaps;
        }

        private static FightHistory.@NonNull TokenSnap snap(Token token) {
            return new FightHistory.TokenSnap(token.getStates().stream().map(FightHistory.StateSnap::of).toList(),
                    token.isActed());
        }

        /**
         * Puts back what a turn change did: the fight and the round as they were, and the states and acted marks of
         * the tokens that are as it left them; not a state the campaign has deleted since, which nothing may have.
         */
        void undo(FightHistory.Step step) {
            Combat before = step.before();
            combat.setStage(before.getStage());
            combat.setCurrent(before.getCurrent());
            combat.setEntries(before.getEntries());
            combat.setDeck(before.getDeck());
            if (map.getTurn() != step.roundBefore()) {
                rounds -= map.getTurn() - step.roundBefore();
                map.setTurn(step.roundBefore());
                mapChanged = true;
            }
            step.tokensBefore().forEach((id, was) -> {
                Token token = onMap.get(id);
                if (token != null && snap(token).equals(step.tokensAfter().get(id)) && !snap(token).equals(was)) {
                    token.setStates(new ArrayList<>(was.states().stream()
                            .filter(state -> states().containsKey(state.stateId()))
                            .map(FightHistory.StateSnap::state).toList()));
                    token.setActed(was.acted());
                    tokens.save(token);
                    touched.add(id);
                }
            });
            CombatEntry current = combat.currentEntry().orElse(null);
            if (current == null) {
                log("Back to round " + map.getTurn(), false);
            } else {
                log("Back to %s's turn", current);
            }
        }

        void requireGm(String message) {
            if (actor != null && !actor.isGm()) {
                throw Errors.forbidden(message);
            }
        }

        /**
         * Refuses a player who does not control every PC/NPC of the entry that the players know of; a free entry is the
         * GM's. One they do not know of (an NPC out of sight, grouped with their PC) does not count: refusing them would
         * tell them of it, and the entry has one turn, which is theirs too.
         */
        void requireControls(CombatEntry entry, String message) {
            if (actor == null || actor.isGm()) {
                return;
            }
            List<Token> shown = knownOf(entry);
            if (entry.isFree() || shown.isEmpty() || !shown.stream().allMatch(t -> BoardAccess.controls(actor, t))) {
                throw Errors.forbidden(message);
            }
        }

        /** The entry the command is about, as {@link #entry(UUID)} finds it; 400 without a command. */
        @NonNull CombatEntry entry(@Nullable EntryCommand cmd) {
            if (cmd == null) {
                throw Errors.badRequest(ENTRY_REQUIRED);
            }
            return entry(cmd.entryId());
        }

        /**
         * The entry with the id; for a player only one the players know of, as if there were no other. 400 without an
         * id, 404 when there is none.
         */
        @NonNull CombatEntry entry(@Nullable UUID id) {
            if (id == null) {
                throw Errors.badRequest(ENTRY_REQUIRED);
            }
            return combat.entry(id).filter(e -> actor == null || actor.isGm() || !hiddenFromPlayers(e))
                    .orElseThrow(() -> Errors.notFound("Entry not found"));
        }

        int indexOf(CombatEntry entry) {
            return combat.getEntries().indexOf(entry);
        }

        /**
         * The entry whose turn it is, which must be the one the command names, when it names one; a player names only
         * those the players know of, and is told the same of any other.
         */
        CombatEntry turnOf(@Nullable CombatEntryCommand cmd) {
            CombatEntry current = combat.currentEntry().orElse(null);
            if (current == null) {
                throw Errors.badRequest("It is nobody's turn");
            }
            boolean named = cmd != null && cmd.entryId() != null;
            if (named && (!cmd.entryId().equals(current.getId())
                    || actor != null && !actor.isGm() && hiddenFromPlayers(current))) {
                throw Errors.conflict("That turn is over already");
            }
            return current;
        }

        boolean hasPc(CombatEntry entry) {
            return entry.getTokens().stream().map(onMap::get).anyMatch(t -> t != null && t.getType() == TokenType.PC);
        }

        /**
         * Whether the players roll this entry themselves: all of its PCs/NPCs they know of are PCs that players control.
         * On a map hidden from them, all of its PCs/NPCs.
         */
        private boolean playersRoll(CombatEntry entry) {
            List<Token> shown = knownOf(entry);
            return rules.playersRoll() && (shown.isEmpty() ? entry.getTokens().stream().map(onMap::get) : shown.stream())
                    .allMatch(t -> t != null && t.getType() == TokenType.PC && t.getOwnerParticipantId() != null);
        }

        /**
         * Whether a roll of the entry is the GM's: any on a map hidden from the players; else one of NPCs only, whose
         * values the GM keeps, or not all in sight.
         */
        private boolean hiddenRoll(CombatEntry entry) {
            return !map.isRevealed() || !hasPc(entry) && (rules.npcValuesGmOnly() || entry.getTokens().stream()
                    .map(onMap::get).anyMatch(t -> t != null && !known(t)));
        }

        /** The entries the command brings, checked against the map and the fight. */
        List<CombatEntry> newEntries(CombatEntriesCommand cmd) {
            if (cmd == null || cmd.entries() == null || cmd.entries().stream().anyMatch(Objects::isNull)) {
                throw Errors.badRequest("Entries are required");
            }
            if (combat.getEntries().size() + cmd.entries().size() > MAX_ENTRIES) {
                throw Errors.badRequest("A fight has at most " + MAX_ENTRIES + " entries");
            }
            Set<UUID> inFight = new HashSet<>();
            combat.getEntries().forEach(e -> inFight.addAll(e.getTokens()));
            List<CombatEntry> made = new ArrayList<>();
            for (CombatEntriesCommand.NewEntry n : cmd.entries()) {
                List<UUID> ids = n.tokenIds() == null ? List.of() : n.tokenIds();
                for (UUID id : ids) {
                    if (id == null || !onMap.containsKey(id)) {
                        throw Errors.notFound("Token not found");
                    }
                    if (!inFight.add(id)) {
                        throw Errors.badRequest(onMap.get(id).getLabel() + " is in the fight already");
                    }
                }
                String label = ids.isEmpty() ? BoardValidation.name(n.label(), MAX_LABEL, "An entry's name") : null;
                CombatEntry entry = new CombatEntry(ids, label);
                entry.setSurprised(!ids.isEmpty() && n.isSurprised());
                entry.setHidden(ids.isEmpty() && n.isHidden());
                if (n.value() != null) {
                    requireValue(n.value());
                    typed(entry, n.value());
                }
                made.add(entry);
            }
            return made;
        }

        /** An entry's value typed: its tie-breakers are worked out from its first PC/NPC's sheet. */
        void typed(CombatEntry entry, int value) {
            Token first = first(entry);
            entry.setValue(value);
            entry.setProblem(null);
            entry.setTies(first == null ? new ArrayList<>() : new ArrayList<>(rolls.ties(campaign(), rules, first)));
            entry.setTieRoll(rolls.tieRoll());
        }

        /**
         * Gathers the values of the entries: their PCs/NPCs get as many entries as the turns they have a round (the
         * extra turns made or taken away), and those the server rolls, or draws, that have no value yet get theirs.
         * Gives the entries and their extra turns, to be put in their places.
         */
        @NonNull List<CombatEntry> gather(Collection<CombatEntry> entries) {
            Set<CombatEntry> gathered = new LinkedHashSet<>(entries);
            for (CombatEntry entry : List.copyOf(entries)) {
                if (!entry.isFree() && !entry.isExtra()) {
                    gathered.addAll(extraTurns(entry));
                }
            }
            if (rules.value() != InitiativeRules.ValueFrom.TYPED) {
                for (CombatEntry entry : gathered) {
                    if (!entry.isFree() && entry.getValue() == null && !playersRoll(entry)) {
                        roll(entry);
                    }
                }
            }
            return List.copyOf(gathered);
        }

        /**
         * Gives the entry's PCs/NPCs as many extra turns as the rules' turns a round say for its first one, less its
         * own: new ones come last, without a value, and those past the count leave (their cards back in the deck).
         * Gives its extra turns.
         */
        private List<CombatEntry> extraTurns(CombatEntry entry) {
            Token first = first(entry);
            int turns = first == null ? 1 : rolls.count(campaign(), first, rules.turns(), InitiativeRules.MAX_TURNS);
            List<CombatEntry> extras = new ArrayList<>(combat.extrasOf(entry));
            while (extras.size() > turns - 1) {
                CombatEntry gone = extras.removeLast();
                releaseCard(gone);
                combat.getEntries().remove(gone);
            }
            while (extras.size() < turns - 1) {
                if (combat.getEntries().size() >= MAX_ENTRIES) {
                    throw Errors.badRequest("A fight has at most " + MAX_ENTRIES + " entries");
                }
                CombatEntry extra = new CombatEntry(entry.getTokens(), null);
                extra.setExtraOf(entry.getId());
                extra.setSurprised(entry.isSurprised());
                combat.getEntries().add(extra);
                extras.add(extra);
            }
            return extras;
        }

        /** The entry's extra turns have its PCs/NPCs, after they changed. */
        void followed(CombatEntry entry) {
            combat.extrasOf(entry).forEach(extra -> {
                if (!extra.getTokens().getFirst().equals(entry.getTokens().getFirst())) {
                    extra.setProblem(null);
                }
                extra.setTokens(new ArrayList<>(entry.getTokens()));
            });
        }

        /** Rolls an entry's value again, or draws its card again: the one it held goes back into the deck first. */
        void reroll(CombatEntry entry) {
            releaseCard(entry);
            roll(entry);
        }

        /**
         * Rolls an entry's value, by its first PC/NPC's sheet: those of a group are alike; or, when the values are
         * drawn, draws its card.
         */
        void roll(CombatEntry entry) {
            Token first = first(entry);
            if (first == null) {
                return;
            }
            if (rules.cards()) {
                draw(entry, first);
                return;
            }
            InitiativeRolls.Rolled roll = rolls.roll(campaign(), rules, first,
                    entry.isSurprised() && map.getTurn() == 1);
            entry.setValue(roll.value());
            entry.setTies(new ArrayList<>(roll.ties()));
            entry.setTieRoll(roll.tieRoll());
            entry.setProblem(roll.problem());
            if (roll.dice() != null) {
                rolled(entry, roll.formula(), List.of(roll.dice()));
            }
        }

        /**
         * Draws the entry's card: as many as the rules' cards drawn say for its first PC/NPC, keeping the best. Every
         * card drawn goes in the dice log. Refused when the deck has none left that no entry holds.
         */
        private void draw(CombatEntry entry, Token first) {
            int count = rolls.count(campaign(), first, rules.cardsDrawn(), InitiativeRules.MAX_CARDS_DRAWN);
            InitiativeCards.Drawn drawn;
            try {
                drawn = rolls.draw(deck(), heldCards(), count, rules.order());
            } catch (InitiativeCards.OutOfCards e) {
                throw Errors.badRequest(e.getMessage());
            }
            giveCard(entry, drawn.kept());
            String what = drawn.drawn().size() == 1 ? "1 card"
                    : drawn.drawn().size() + " cards, keeping the " + (rules.order() == InitiativeRules.Order
                    .HIGHEST_FIRST ? "highest" : "lowest");
            rolled(entry, what, drawn.drawn().stream().map(card -> InitiativeCards.shown(rules.deck(), card)).toList());
        }

        /** Notes what was rolled for the entry; a roll everybody gets names only the PCs/NPCs the players know of. */
        private void rolled(CombatEntry entry, String what, List<DiceNotation.RolledRoll> results) {
            boolean hidden = hiddenRoll(entry);
            UUID of = entry.getTokens().stream().filter(id -> hidden || onMap.containsKey(id) && known(onMap.get(id)))
                    .findFirst().orElseThrow();
            rolled.computeIfAbsent(new RollKey(what, hidden), _ -> new ArrayList<>())
                    .add(new RollDto.PcRoll(of, name(entry, hidden), results));
        }

        /** The entry holds the card, which is its value; its tie-breakers are worked out from its first PC/NPC. */
        void giveCard(CombatEntry entry, int card) {
            Token first = first(entry);
            entry.setCard(card);
            entry.setValue(InitiativeCards.value(rules.deck(), card));
            entry.setProblem(null);
            entry.setTies(first == null ? new ArrayList<>() : new ArrayList<>(rolls.ties(campaign(), rules, first)));
            entry.setTieRoll(rolls.tieRoll());
        }

        /** The entry lets its card go, back into the deck, to be drawn again. */
        void releaseCard(CombatEntry entry) {
            Integer card = entry.getCard();
            if (card == null) {
                return;
            }
            if (rules.cards()) {
                InitiativeCards.putBack(deck(), card);
            }
            entry.setCard(null);
        }

        /** The fight's deck, of the kind the rules name (a new one when they name another). */
        CombatDeck deck() {
            CombatDeck deck = InitiativeCards.deckOf(combat.getDeck(), rules.deck(), heldCards());
            combat.setDeck(deck);
            return deck;
        }

        /** The cards the entries hold. */
        private @NonNull List<Integer> heldCards() {
            return combat.getEntries().stream().map(CombatEntry::getCard).filter(Objects::nonNull).toList();
        }

        /** The entry's PCs/NPCs the players know of, in its order. */
        private @NonNull List<Token> knownOf(CombatEntry entry) {
            return entry.getTokens().stream().map(onMap::get).filter(t -> t != null && known(t)).toList();
        }

        /** Whether the players know of any of the PCs/NPCs with the ids when the map is shown to them. */
        private boolean knowAnyOnceShown(Set<UUID> ids) {
            return ids.stream().map(onMap::get).anyMatch(t -> t != null && fog.playersKnowOnceShown(map, t));
        }

        /**
         * The PC/NPC of the entry whose sheet its value, cards and turns are worked out from (see {@link #first(List)});
         * null for a free entry.
         */
        private @Nullable Token first(CombatEntry entry) {
            return entry.isFree() ? null : first(entry.getTokens());
        }

        /**
         * The first of those with the ids that the players know of, so that what they get never tells of the sheet of
         * one they do not. When they know of none (on a map hidden from them, say), the first PC, whom they know of once
         * the map is shown, else the first revealed NPC, else the first of all.
         */
        private @Nullable Token first(List<UUID> tokenIds) {
            List<Token> all = tokenIds.stream().map(onMap::get).filter(Objects::nonNull).toList();
            return all.stream().filter(this::known).findFirst()
                    .or(() -> all.stream().filter(t -> t.getType() == TokenType.PC).findFirst())
                    .or(() -> all.stream().filter(Token::isRevealed).findFirst())
                    .or(() -> all.stream().findFirst()).orElse(null);
        }

        /** An entry as the logs name it: its PCs'/NPCs' names, {@code all} of them or those the players know of. */
        private String name(CombatEntry entry, boolean all) {
            String names = entry.getTokens().stream().map(onMap::get).filter(Objects::nonNull)
                    .filter(t -> all || known(t)).map(Token::getLabel).collect(Collectors.joining(", "));
            return names.length() > MAX_ROLL_NAME ? names.substring(0, MAX_ROLL_NAME - 1) + "…" : names;
        }

        /** An entry whose value came takes its place: all are sorted again while the values are gathered. */
        void placed(CombatEntry entry) {
            if (combat.getStage() == Combat.Stage.GATHERING) {
                order.sort(combat.getEntries());
            } else {
                order.place(combat.getEntries(), entry);
            }
        }

        /** The first round starts once every entry has a value, while they are gathered. */
        void beginIfGathered() {
            List<CombatEntry> entries = combat.getEntries();
            if (combat.getStage() == Combat.Stage.GATHERING && !entries.isEmpty()
                    && entries.stream().allMatch(e -> e.getValue() != null)) {
                beginRound(true);
            }
        }

        /** The round starts, with the entries in their order when {@code sort}, and the first to act has the turn. */
        void beginRound(boolean sort) {
            if (sort) {
                order.sort(combat.getEntries());
            }
            combat.setStage(Combat.Stage.RUNNING);
            log("Round " + map.getTurn(), false);
            advance(-1);
        }

        /**
         * The turn passes to the first entry after {@code from} still to act this round, passing over those that may
         * not act; after the last, the round is over.
         */
        void advance(int from) {
            List<CombatEntry> entries = combat.getEntries();
            for (int i = from + 1; i < entries.size(); i++) {
                CombatEntry entry = entries.get(i);
                if (!entry.isWaiting()) {
                    continue;
                }
                // what counts down as its turn starts may let it act after all
                turnStarts(entry);
                if (passedOver(entry)) {
                    entry.setPassed(true);
                    turnEnds(entry);
                    markActed(entry);
                    log("%s is passed over", entry);
                    continue;
                }
                combat.setCurrent(entry.getId());
                combat.setStage(Combat.Stage.RUNNING);
                log("%s's turn", entry);
                return;
            }
            combat.setCurrent(null);
            combat.setStage(Combat.Stage.ROUND_OVER);
            log("Round " + map.getTurn() + " is over", false);
        }

        /**
         * Whether the entry gets no turn: all of its PCs/NPCs are in a state that keeps them from acting, or it was
         * surprised and the surprised skip the first round.
         */
        private boolean passedOver(CombatEntry entry) {
            if (entry.isFree()) {
                return false;
            }
            if (entry.isSurprised() && map.getTurn() == 1
                    && rules.surprise() == InitiativeRules.Surprise.SKIP_FIRST_TURN) {
                return true;
            }
            return entry.getTokens().stream().map(onMap::get).filter(Objects::nonNull)
                    .allMatch(t -> t.inAnyState(noAction));
        }

        /**
         * The next round: as {@link #newRound(ParticipantPrincipal, UUID, UUID)} says. When cards are drawn every round,
         * those dealt are put aside, but for the entries that keep theirs, and the deck is shuffled as the rules say.
         */
        void newRound() {
            boolean joker = combat.getEntries().stream().map(CombatEntry::getCard)
                    .anyMatch(card -> card != null && InitiativeCards.joker(rules.deck(), card));
            touched(turns.countOn(map, this::countsAtNewRound, ended));
            rounds++;
            for (CombatEntry entry : combat.getEntries()) {
                entry.setActed(false);
                entry.setPassed(false);
                entry.setHeld(false);
                entry.setWaited(false);
                entry.setStarted(false);
                entry.setEnded(false);
            }
            if (rules.when() == InitiativeRules.When.EVERY_ROUND) {
                for (CombatEntry entry : combat.getEntries()) {
                    if (entry.isKeepCard() && entry.getCard() != null && rules.cardsKept()) {
                        entry.setKeepCard(false);
                    } else if (!entry.isFree()) {
                        entry.clearValue();
                        entry.setKeepCard(false);
                    }
                }
                shuffleForRound(joker);
                combat.setStage(Combat.Stage.GATHERING);
                combat.setCurrent(null);
                gather(combat.getEntries());
                order.sort(combat.getEntries());
                beginIfGathered();
            } else {
                shuffleForRound(joker);
                beginRound(false);
            }
        }

        /**
         * Shuffles the deck for a new round: every round, or after a round that ended with a Joker dealt
         * ({@code joker}), as the rules say.
         */
        private void shuffleForRound(boolean joker) {
            if (!rules.cards() || combat.getDeck() == null) {
                return;
            }
            if (rules.shuffle() == InitiativeRules.Shuffle.EVERY_ROUND
                    || rules.shuffle() == InitiativeRules.Shuffle.AFTER_JOKER && joker) {
                InitiativeCards.shuffle(deck(), heldCards());
            }
        }

        /**
         * An entry leaves the fight, and with it its extra turns, their cards back in the deck; when it was the turn
         * of one of them, the turn passes on. {@code known}: whether the players know of it.
         */
        void leave(CombatEntry entry, boolean known) {
            List<CombatEntry> gone = new ArrayList<>(combat.extrasOf(entry));
            gone.add(entry);
            CombatEntry current = combat.currentEntry().orElse(null);
            int at = current != null && gone.contains(current) ? indexOf(current) : -1;
            int before = (int) gone.stream().filter(e -> indexOf(e) < at).count();
            for (CombatEntry e : gone) {
                releaseCard(e);
                combat.getEntries().remove(e);
            }
            forgetTurnsOf(gone, _ -> known);
            if (at >= 0) {
                advance(at - before - 1);
            }
            Set<UUID> stayed = new LinkedHashSet<>(entry.getTokens());
            combat.getEntries().stream().filter(e -> !Collections.disjoint(e.getTokens(), stayed)).findFirst()
                    .ifPresent(this::markActed);
            beginIfGathered();
        }

        /**
         * Marks the entry's PCs/NPCs as having acted, or not: one has once all of its entries (its own and its extra
         * turns) are done this round. Those in a state that keeps them from acting stay marked.
         */
        void markActed(CombatEntry entry) {
            for (UUID id : entry.getTokens()) {
                Token token = onMap.get(id);
                if (token == null) {
                    continue;
                }
                boolean mark = combat.entriesOf(id).stream().allMatch(CombatEntry::isDone)
                        || token.inAnyState(noAction);
                if (token.isActed() != mark) {
                    token.setActed(mark);
                    tokens.save(token);
                    touched.add(id);
                }
            }
        }

        /** Notes what the turn tracker changed: the map, and the tokens it sent. */
        void touched(List<BoardEvent> events) {
            for (BoardEvent event : events) {
                if (event.type() == EventType.MAP_UPDATED) {
                    mapChanged = true;
                } else if (event.token() != null) {
                    touched.add(event.token().id());
                }
            }
        }

        /** Saves the map with its fight and gives the events and rolls of the command. */
        @NonNull Change finish() {
            maps.save(map);
            List<BoardEvent> events = new ArrayList<>();
            if (mapChanged) {
                events.add(BoardEvent.mapUpdated(MapDto.from(map)));
            }
            for (UUID id : touched) {
                Token token = onMap.get(id);
                if (token != null) {
                    // A fight moves nobody, so whom the players know now is whom they knew
                    events.add(BoardEvent.tokenUpdated(map.getId(), tokenCache.dto(token), known(token)));
                }
            }
            touchedForGms.stream().filter(id -> !touched.contains(id)).map(onMap::get).filter(Objects::nonNull)
                    .forEach(token -> events.add(BoardEvent.tokenUpdatedForGms(map.getId(), tokenCache.dto(token))));
            events.add(event(map, rules, fresh));
            UUID mapId = map.getId();
            if (!ended.isEmpty()) {
                for (StateEndedDto e : ended) {
                    Token token = onMap.get(e.tokenId());
                    CampaignState was = states().get(e.stateId());
                    log("%s is over: %s".formatted(was == null ? "A state" : was.getName(),
                            token == null ? "?" : token.getLabel()), map.isStateTurnsGmOnly()
                            || token == null || !known(token));
                }
                events.add(BoardEvent.statesEnded(mapId, ended));
            }
            if (rounds != 0) {
                events.addAll(time.roundsPassed(map, rounds));
            }
            boolean over = map.getCombat() == null;
            List<CombatLogLine> lines = over ? List.of() : List.copyOf(log);
            if (!lines.isEmpty()) {
                events.add(BoardEvent.combatLogged(mapId, lines));
            }
            FightHistory.Step step = over || combatBefore == null ? null : new FightHistory.Step(combatBefore,
                    roundBefore, tokensBefore, JsonColumn.COMBAT.write(combat), map.getTurn(), snaps());
            boolean anew = fresh || over;
            boolean starts = fresh;
            boolean byPlayer = actor != null && !actor.isGm();
            UUID sessionId = map.getSessionId();
            Instant now = Instant.now();
            state.afterCommit(() -> {
                if (anew) {
                    history.clear(mapId);
                }
                if (starts) {
                    fightLog.start(sessionId, mapId, now);
                }
                if (!lines.isEmpty()) {
                    fightLog.add(sessionId, mapId, lines, byPlayer);
                }
                if (over) {
                    fightLog.end(sessionId, mapId, now);
                }
                if (step != null) {
                    history.push(mapId, step);
                }
            });
            return new Change(events, rolls());
        }

        private List<RollDto> rolls() {
            if (rolled.isEmpty()) {
                return List.of();
            }
            UUID roller = actor == null ? null : actor.participantId();
            String name = roller == null ? "?"
                    : participants.findById(roller).map(Participant::getDisplayName).orElse("?");
            Instant at = Instant.now();
            List<RollDto> made = new ArrayList<>();
            rolled.forEach((key, pcs) -> made.add(new RollDto(UUID.randomUUID(), roller, name, key.formula(),
                    List.<DiceNotation.RolledRoll>of(), key.hidden(), at, List.copyOf(pcs), false, ROLL_LABEL)));
            return made;
        }
    }

    /** Rolls of the same formula that are hidden, or not, go in one roll of the dice log. */
    private record RollKey(String formula, boolean hidden) {
    }

    /** The turns a state counts down at: those of an entry, as they start ({@code atStart}) or end. */
    private record Clock(CombatEntry entry, boolean atStart) {
    }
}
