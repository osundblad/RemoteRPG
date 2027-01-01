package se.eris.rrpg.remoterpg.ws;

import org.jspecify.annotations.NonNull;
import org.springframework.context.event.EventListener;
import org.springframework.core.annotation.Order;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.messaging.simp.user.SimpSession;
import org.springframework.messaging.simp.user.SimpUser;
import org.springframework.messaging.simp.user.SimpUserRegistry;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CombatDto;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.CombatChanged;
import se.eris.rrpg.remoterpg.service.DiscordChanged;
import se.eris.rrpg.remoterpg.service.LogsChanged;
import se.eris.rrpg.remoterpg.service.PartyPlayersChanged;
import se.eris.rrpg.remoterpg.service.SavingChanged;
import se.eris.rrpg.remoterpg.service.ScheduleChanged;
import se.eris.rrpg.remoterpg.service.DiscordEvents;
import se.eris.rrpg.remoterpg.service.DragSnapshots;
import se.eris.rrpg.remoterpg.service.FogChanged;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.PlayersFightBehind;
import se.eris.rrpg.remoterpg.service.PlayersFights;
import se.eris.rrpg.remoterpg.service.RulesUpdate;
import se.eris.rrpg.remoterpg.service.ShownDrags;

import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Predicate;

/**
 * Sends board events on two topics: the game master's topic gets everything, the players' topic only what
 * {@link PlayerFilter} lets through, and the players an event concerns alone get what it has for them privately
 * (handouts, on {@code /user/queue/handout}). Every event also tells {@link DragSnapshots} what it may have made out of date.
 */
@Component
public class BoardEventPublisher {

    private final SimpMessagingTemplate template;
    private final PlayerFilter filter;
    private final FogService fog;
    private final DragSnapshots drags;
    private final DiscordEvents discord;
    private final SimpUserRegistry users;
    private final PlayersFights fights;
    private final ShownDrags shownDrags;
    private final ParticipantSockets sockets;

    public BoardEventPublisher(SimpMessagingTemplate template, PlayerFilter filter, FogService fog,
                               DragSnapshots drags, DiscordEvents discord, SimpUserRegistry users,
                               PlayersFights fights, ShownDrags shownDrags,
                               ParticipantSockets sockets) {
        this.sockets = sockets;
        this.shownDrags = shownDrags;
        this.template = template;
        this.users = users;
        this.fights = fights;
        this.filter = filter;
        this.fog = fog;
        this.drags = drags;
        this.discord = discord;
    }

    public static @NonNull String gmTopic(UUID sessionId) {
        return "/topic/session/" + sessionId + "/board/gm";
    }

    public static @NonNull String playersTopic(UUID sessionId) {
        return "/topic/session/" + sessionId + "/board/players";
    }

    public void publish(UUID sessionId, BoardEvent event) {
        if (event.type() == EventType.OWNER_OFFER) {
            privately(event); // not the other GMs' business either
            return;
        }
        drags.seen(sessionId, event);
        discord.seen(sessionId, event);
        template.convertAndSend(gmTopic(sessionId), event);
        BoardEvent forPlayers = filter.forPlayers(shownDrags.before(event));
        shownDrags.sent(event, forPlayers);
        if (event.type() == EventType.COMBAT_UPDATED && forPlayers != null && forPlayers.combat() != null) {
            entriesChanged(sessionId, event.mapId(),
                    fights.send(event.mapId(), forPlayers.combat(), !event.playersKnew(),
                            toPlayers(sessionId, event.mapId())));
        } else if (forPlayers != null) {
            template.convertAndSend(playersTopic(sessionId), forPlayers);
        }
        if (event.type() == EventType.COMBAT_UPDATED && (forPlayers == null || forPlayers.combat() == null)
                || event.type() == EventType.MAP_REMOVED) {
            fights.forget(List.of(event.mapId()));
        }
        if (event.type() == EventType.TOKEN_UPDATED || event.type() == EventType.TOKEN_MOVED && event.settled()) {
            fightIfChanged(sessionId, event.mapId());
        }
        // The initiative rules say whether the NPCs' values are the GM's
        if (event.type() == EventType.SETTINGS_CHANGED) {
            fights.on(sessionId).forEach(mapId -> fightIfChanged(sessionId, mapId));
        }
        if (event.privately() != null) {
            privately(event);
        }
    }

    private void privately(BoardEvent event) {
        event.privately().forEach(to -> {
            if (to.themselves() == null) {
                toParticipant(to.participantId(), HANDOUT_QUEUE, to.event());
            } else {
                Set<String> theirs = sockets.runningAs(to.participantId(), to.themselves());
                toParticipant(to.participantId(), HANDOUT_QUEUE, to.event(), theirs::contains);
            }
        });
    }

    /** Sends the players the fight on the map as they see it now, when it is not what they have. */
    private void fightIfChanged(UUID sessionId, UUID mapId) {
        entriesChanged(sessionId, mapId, fights.sendIfChanged(mapId, toPlayers(sessionId, mapId)));
    }

    /**
     * Entries came into the players' fight on the map, or left it. Whose turns a state counts on is told only of an
     * entry they know, so the tokens they see with such a state are sent again.
     */
    private void entriesChanged(UUID sessionId, UUID mapId, Set<UUID> entries) {
        fog.countingOn(mapId, entries).forEach(token ->
                template.convertAndSend(playersTopic(sessionId), BoardEvent.tokenUpdated(mapId, token)));
    }

    /** Sends the players a fight on the map, as they may know it. */
    private Consumer<CombatDto> toPlayers(UUID sessionId, UUID mapId) {
        return fight -> template.convertAndSend(playersTopic(sessionId), BoardEvent.combatUpdated(mapId, fight));
    }

    /** The private queue a player gets the handouts they may read on, and a GM what only concerns them. */
    static final String HANDOUT_QUEUE = "/queue/handout";

    /** Publishes each event it is given in the campaign, as {@link #publish}: for {@code events.forEach(...)}. */
    public Consumer<BoardEvent> to(UUID sessionId) {
        return event -> publish(sessionId, event);
    }

    /** Publishes an event in its own campaign, as {@link #publish(UUID, BoardEvent)}: e.g. a user's new name. */
    public void publish(CampaignMembers.CampaignEvent change) {
        publish(change.sessionId(), change.event());
    }

    /** Sends an event only to the game master (e.g. a player's request to follow the GM's view). */
    public void toGm(UUID sessionId, BoardEvent event) {
        template.convertAndSend(gmTopic(sessionId), event);
    }

    /**
     * Sends the GM's shared view to one participant's private queue, so only the player who asked to follow jumps
     * (not everyone). The client subscribes to {@code /user/queue/gm-view}.
     */
    public void gmViewTo(UUID participantId, BoardEvent event) {
        toParticipant(participantId, "/queue/gm-view", event);
    }

    /**
     * Sends a changed character sheet to the game master and, on their private queue
     * ({@code /user/queue/sheet}), to the players controlling the PC (without the held experience); then the token
     * updates (wounds) to everybody.
     */
    public void publishSheet(CharacterSheets.Change change) {
        toGm(change.sessionId(), change.sheet());
        change.owners().forEach(owner ->
                toParticipant(owner, "/queue/sheet", change.playerSheet()));
        change.tokens().forEach(event -> publish(change.sessionId(), event));
    }

    /**
     * Sends a change of the campaign's rules and what followed from it, in the order of {@link RulesUpdate}: the rules
     * first, then the sheet layout, so a client has both before the sheets that use them, then the sheets and the
     * tokens' wounds.
     */
    public void publishRules(UUID sessionId, RulesUpdate update) {
        publish(sessionId, update.event());
        if (update.layout() != null) {
            publish(sessionId, update.layout());
        }
        update.sheets().forEach(this::publishSheet);
        update.wounds().forEach(to(sessionId));
    }

    /**
     * Sends a roll to everybody, or a hidden one only to the game master and, on their private queue
     * ({@code /user/queue/roll}), to the player who rolled it, unless it is one of the GM's (see
     * {@link RollDto#gmsOwn}).
     */
    public void publishRoll(UUID sessionId, BoardEvent event) {
        if (!event.roll().hidden()) {
            publish(sessionId, event);
            return;
        }
        toGm(sessionId, event);
        if (!event.roll().gmsOwn()) {
            toParticipant(event.roll().participantId(), "/queue/roll", event);
        }
    }

    /**
     * Sends to the participant's own queue on each of their connections (each tab they have open), one connection at a
     * time: Spring's sending to all of a user's connections at once, with the order of what each is sent kept, reaches
     * only the first of them.
     */
    private void toParticipant(UUID participantId, String queue, Object payload) {
        toParticipant(participantId, queue, payload, _ -> true);
    }

    /** The same, only on the connections whose id passes. */
    private void toParticipant(UUID participantId, String queue, Object payload, Predicate<String> connections) {
        SimpUser user = users.getUser(participantId.toString());
        if (user == null) {
            return;
        }
        for (SimpSession connection : user.getSessions()) {
            if (connections.test(connection.getId())) {
                toConnection(connection.getId(), queue, payload);
            }
        }
    }

    private void toConnection(String connection, String queue, Object payload) {
        SimpMessageHeaderAccessor headers = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
        // Its id as the user's name too: the message reaches that connection or, when it has just closed, nobody.
        // By the participant's id Spring would then send it to their other connections, which may not have passed.
        headers.setSessionId(connection);
        headers.setLeaveMutable(true);
        template.convertAndSendToUser(connection, queue, payload, headers.getMessageHeaders());
    }

    /** A command was dropped before it was handled: its sender is told, as of one that failed as it was. */
    @EventListener
    public void onNotChecked(CampaignOrderInterceptor.NotChecked dropped) {
        toConnection(dropped.connection(), "/queue/errors", BoardMessageController.answerTo(dropped.cause()));
    }

    /** The campaign's Discord channel changed (connected, or stopped taking messages): its GMs ask for it again. */
    @EventListener
    public void onDiscordChanged(DiscordChanged changed) {
        toGm(changed.sessionId(), BoardEvent.discordChanged());
    }

    /** The campaign has not been saved for a while, or is again: for its GMs only, who may tell the table. */
    @EventListener
    public void onSavingChanged(SavingChanged changed) {
        toGm(changed.sessionId(), BoardEvent.savingChanged(changed.unsavedSince()));
    }

    /** The campaign's planned sessions changed: everybody asks for them again, once the change has been committed. */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onScheduleChanged(ScheduleChanged changed) {
        publish(changed.sessionId(), BoardEvent.scheduleChanged());
    }

    /** A campaign's logs lost or got back rolls or fights: everybody asks for them again, once that has been done. */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onLogsChanged(LogsChanged changed) {
        publish(changed.sessionId(), BoardEvent.logsChanged());
    }

    /** A fight changed by another command (a token deleted, an NPC revealed): sent once that has been committed. */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onCombatChanged(CombatChanged changed) {
        changed.events().forEach(to(changed.sessionId()));
    }

    /** PCs in parties of travel maps were deleted, put back or given away: sent once that has been committed. */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onPartyPlayersChanged(PartyPlayersChanged changed) {
        changed.events().forEach(to(changed.sessionId()));
    }

    /**
     * A player loaded the board with an older fight than the one now: the players are sent the fight as it is now,
     * when it is not what they have, once the load is over.
     */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onPlayersFightBehind(PlayersFightBehind behind) {
        fightIfChanged(behind.sessionId(), behind.mapId());
    }

    /** Fog changes come with a ready-made event per audience. Sent after the change has been committed. */
    @Order(2)
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onFogChanged(FogChanged changed) {
        if (changed.gm() != null) {
            template.convertAndSend(gmTopic(changed.sessionId()), changed.gm());
        }
        if (changed.players() != null && fog.isRevealed(changed.mapId())) {
            template.convertAndSend(playersTopic(changed.sessionId()), changed.players());
        }
        fightIfChanged(changed.sessionId(), changed.mapId());
    }
}
