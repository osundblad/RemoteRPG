package se.eris.rrpg.remoterpg.service;

import jakarta.annotation.PreDestroy;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.domain.Combat;
import se.eris.rrpg.remoterpg.domain.CombatEntry;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.CombatDto;
import se.eris.rrpg.remoterpg.dto.Presence;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

/**
 * Pings a player in the campaign's Discord channel when it is their PC's turn in a fight and they are away from the
 * board (not connected, their browser showing another tab or window, or they said they are away), while a session is on (a player is on the board): once
 * the turn has stood a moment ({@link #STANDS}), so a GM going back and forth with Next and Previous posts nothing, and
 * once for each turn of a round. NPCs' turns are never posted, nor the rounds, nor anything of a fight on a map hidden
 * from the players.
 */
@Service
public class DiscordTurns {

    private static final Logger log = LoggerFactory.getLogger(DiscordTurns.class);
    /** How long a turn stands before its away players are pinged. */
    static final Duration STANDS = Duration.ofSeconds(10);

    private final CampaignDiscord discord;
    private final GameMapRepository maps;
    private final TokenRepository tokens;
    private final ParticipantRepository participants;
    private final PresenceTracker presence;
    /** Who said they are away, who count as away too. */
    private final TableSignals signals;
    private final ScheduledExecutorService timer;
    private final Duration stands;
    /** For each map, the turn waiting to stand, and its check. */
    private final Map<UUID, Waiting> waiting = new ConcurrentHashMap<>();
    /** For each map with a fight, the last turn its away players were pinged for. */
    private final Map<UUID, Turn> pinged = new ConcurrentHashMap<>();

    private record Waiting(UUID entryId, ScheduledFuture<?> check) {
    }

    /** A turn of a fight: whose (an entry's) in which round. */
    private record Turn(UUID entryId, int round) {
    }

    /**
     * Presence comes lazily: the presence service sends its events through {@code ws.BoardEventPublisher}, which hands
     * them to the Discord channels ({@link DiscordEvents}).
     */
    @Autowired
    public DiscordTurns(CampaignDiscord discord, GameMapRepository maps, TokenRepository tokens,
                        ParticipantRepository participants, @Lazy PresenceTracker presence, TableSignals signals) {
        this(discord, maps, tokens, participants, presence, signals,
                Executors.newSingleThreadScheduledExecutor(Thread.ofPlatform().name("discord-turns").daemon()
                        .factory()), STANDS);
    }

    DiscordTurns(CampaignDiscord discord, GameMapRepository maps, TokenRepository tokens,
                 ParticipantRepository participants, PresenceTracker presence, TableSignals signals,
                 ScheduledExecutorService timer, Duration stands) {
        this.discord = discord;
        this.maps = maps;
        this.tokens = tokens;
        this.participants = participants;
        this.presence = presence;
        this.signals = signals;
        this.timer = timer;
        this.stands = stands;
    }

    /** Stops the checks still waiting, as the server stops. */
    @PreDestroy
    void stop() {
        timer.shutdownNow();
    }

    /**
     * The fight on a map changed, as the GM's event has it (null: it is over): a new turn is checked once it has stood
     * a moment, and a turn still waiting keeps waiting.
     */
    public void combatUpdated(UUID sessionId, @Nullable UUID mapId, @Nullable CombatDto combat) {
        if (!discord.available() || mapId == null) {
            return;
        }
        UUID current = combat == null || combat.stage() != Combat.Stage.RUNNING ? null : combat.current();
        if (combat == null) {
            pinged.remove(mapId);
        }
        waiting.compute(mapId, (_, before) -> {
            if (before != null && before.entryId().equals(current)) {
                return before;
            }
            if (before != null) {
                before.check().cancel(false);
            }
            if (current == null) {
                return null;
            }
            Runnable check = () -> {
                Thread.ofVirtual().name("discord-turn").start(() -> stood(sessionId, mapId, current));
            };
            return new Waiting(current, timer.schedule(check, stands.toMillis(), TimeUnit.MILLISECONDS));
        });
    }

    /** Whether the entry's turn on the map waits to have stood: its check is yet to come. */
    boolean waits(UUID mapId, UUID entryId) {
        Waiting turn = waiting.get(mapId);
        return turn != null && turn.entryId().equals(entryId);
    }

    /** The entry's turn on the map has stood since it began: its away players are pinged if it still is its turn. */
    void stood(UUID sessionId, UUID mapId, UUID entryId) {
        waiting.computeIfPresent(mapId, (_, w) -> w.entryId().equals(entryId) ? null : w);
        try {
            if (!discord.postsTurns(sessionId)) {
                return;
            }
            GameMap map = maps.findByIdAndSessionId(mapId, sessionId).orElse(null);
            Combat combat = map == null || !map.isRevealed() ? null : map.getCombat();
            CombatEntry entry = combat == null || combat.getStage() != Combat.Stage.RUNNING ? null
                    : combat.currentEntry().filter(e -> e.getId().equals(entryId)).orElse(null);
            Turn turn = entry == null ? null : new Turn(entryId, map.getTurn());
            if (turn == null || turn.equals(pinged.get(mapId))) {
                return;
            }
            List<Token> pcs = tokens.findByMapIdOrderByCreatedAt(mapId).stream()
                    .filter(t -> entry.getTokens().contains(t.getId()) && t.getType() == TokenType.PC
                            && t.getOwnerParticipantId() != null)
                    .toList();
            List<Participant> players = participants.findBySessionIdOrderByCreatedAt(sessionId).stream()
                    .filter(p -> p.getRole() == Role.PLAYER)
                    .toList();
            boolean sessionOn = players.stream()
                    .anyMatch(p -> presence.presenceOf(sessionId, p.getId()) != Presence.DISCONNECTED);
            Set<UUID> owners = pcs.stream().map(Token::getOwnerParticipantId).collect(Collectors.toSet());
            List<Participant> away = players.stream()
                    .filter(p -> owners.contains(p.getId())
                            && (presence.presenceOf(sessionId, p.getId()) != Presence.CONNECTED
                            || signals.isAway(sessionId, p.getId())))
                    .toList();
            if (!sessionOn || away.isEmpty()) {
                return;
            }
            pinged.put(mapId, turn);
            discord.turn(sessionId, pcs.stream().map(Token::getLabel).distinct().toList(), turn.round(), away);
        } catch (RuntimeException e) {
            log.warn("Could not ping the turn of campaign {} in Discord: {}", sessionId, e.getClass().getSimpleName());
        }
    }
}
