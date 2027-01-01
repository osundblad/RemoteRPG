package se.eris.rrpg.remoterpg.ws;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.messaging.converter.MessageConversionException;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.Header;
import org.springframework.messaging.handler.annotation.MessageExceptionHandler;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.messaging.handler.annotation.support.MethodArgumentNotValidException;
import org.springframework.messaging.handler.annotation.support.MethodArgumentTypeMismatchException;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.annotation.SendToUser;
import org.springframework.stereotype.Controller;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.TravelPicture;
import se.eris.rrpg.remoterpg.domain.TravelRules;
import se.eris.rrpg.remoterpg.dto.ActNowCommand;
import se.eris.rrpg.remoterpg.dto.AddClockCommand;
import se.eris.rrpg.remoterpg.dto.AddHandoutCommand;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.AddWallsCommand;
import se.eris.rrpg.remoterpg.dto.AddedDto;
import se.eris.rrpg.remoterpg.dto.AssignOwnerCommand;
import se.eris.rrpg.remoterpg.dto.AwayCommand;
import se.eris.rrpg.remoterpg.dto.BackgroundColorCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.ChooseCardCommand;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand;
import se.eris.rrpg.remoterpg.dto.CombatEntryCommand;
import se.eris.rrpg.remoterpg.dto.CopyTokensCommand;
import se.eris.rrpg.remoterpg.dto.DefaultVisionCommand;
import se.eris.rrpg.remoterpg.dto.DismissSuggestionCommand;
import se.eris.rrpg.remoterpg.dto.DuplicateObjectCommand;
import se.eris.rrpg.remoterpg.dto.EraseAlongCommand;
import se.eris.rrpg.remoterpg.dto.EraseStrokeCommand;
import se.eris.rrpg.remoterpg.dto.EraseWallPartsCommand;
import se.eris.rrpg.remoterpg.dto.EraseWallPieceCommand;
import se.eris.rrpg.remoterpg.dto.ErrorMessage;
import se.eris.rrpg.remoterpg.dto.ExploreHexesCommand;
import se.eris.rrpg.remoterpg.dto.FloorCommand;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.GmView;
import se.eris.rrpg.remoterpg.dto.GridColorCommand;
import se.eris.rrpg.remoterpg.dto.GridCommand;
import se.eris.rrpg.remoterpg.dto.GridOpacityCommand;
import se.eris.rrpg.remoterpg.dto.GroupEntriesCommand;
import se.eris.rrpg.remoterpg.dto.HandCommand;
import se.eris.rrpg.remoterpg.dto.HatchingColorCommand;
import se.eris.rrpg.remoterpg.dto.HatchingCommand;
import se.eris.rrpg.remoterpg.dto.HeartbeatCommand;
import se.eris.rrpg.remoterpg.dto.HidePartyCommand;
import se.eris.rrpg.remoterpg.dto.HideSiteCommand;
import se.eris.rrpg.remoterpg.dto.ImageOffsetCommand;
import se.eris.rrpg.remoterpg.dto.ImageScaleCommand;
import se.eris.rrpg.remoterpg.dto.KeepCardCommand;
import se.eris.rrpg.remoterpg.dto.LightSettings;
import se.eris.rrpg.remoterpg.dto.LowerHandCommand;
import se.eris.rrpg.remoterpg.dto.MakeStairsCommand;
import se.eris.rrpg.remoterpg.dto.MapElevationLimitsCommand;
import se.eris.rrpg.remoterpg.dto.MapGridCommand;
import se.eris.rrpg.remoterpg.dto.MapScaleCommand;
import se.eris.rrpg.remoterpg.dto.MapTokenSnapCommand;
import se.eris.rrpg.remoterpg.dto.MapWallsStopCommand;
import se.eris.rrpg.remoterpg.dto.MeasureCommand;
import se.eris.rrpg.remoterpg.dto.MoveEntryCommand;
import se.eris.rrpg.remoterpg.dto.MoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.MoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.MoveSiteCommand;
import se.eris.rrpg.remoterpg.dto.MoveStrokesCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.MoveWallsCommand;
import se.eris.rrpg.remoterpg.dto.OpenHandoutCommand;
import se.eris.rrpg.remoterpg.dto.AddToPartyCommand;
import se.eris.rrpg.remoterpg.dto.BringToPartyCommand;
import se.eris.rrpg.remoterpg.dto.PartyLookCommand;
import se.eris.rrpg.remoterpg.dto.PartyMemberCommand;
import se.eris.rrpg.remoterpg.dto.PartyTimeCommand;
import se.eris.rrpg.remoterpg.dto.PingCommand;
import se.eris.rrpg.remoterpg.dto.PlacePartyCommand;
import se.eris.rrpg.remoterpg.dto.PlaceStrokesCommand;
import se.eris.rrpg.remoterpg.dto.PlaceWallsCommand;
import se.eris.rrpg.remoterpg.dto.PlacementAreasCommand;
import se.eris.rrpg.remoterpg.dto.RemoveClockCommand;
import se.eris.rrpg.remoterpg.dto.RemoveFloorCommand;
import se.eris.rrpg.remoterpg.dto.RemoveHandoutCommand;
import se.eris.rrpg.remoterpg.dto.RemoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.RemoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.RemovePartyCommand;
import se.eris.rrpg.remoterpg.dto.RemoveSiteCommand;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RenameMapCommand;
import se.eris.rrpg.remoterpg.dto.ReorderFloorsCommand;
import se.eris.rrpg.remoterpg.dto.ReorderMapsCommand;
import se.eris.rrpg.remoterpg.dto.ReorderObjectsCommand;
import se.eris.rrpg.remoterpg.dto.ResizeMapCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.RevealRollCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.RollCommand;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.RollInitiativeCommand;
import se.eris.rrpg.remoterpg.dto.SafetyCardCommand;
import se.eris.rrpg.remoterpg.dto.SafetyCardGotCommand;
import se.eris.rrpg.remoterpg.dto.SetActedCommand;
import se.eris.rrpg.remoterpg.dto.SetInitiativeCommand;
import se.eris.rrpg.remoterpg.dto.SetRoleCommand;
import se.eris.rrpg.remoterpg.dto.SetTokenElevationCommand;
import se.eris.rrpg.remoterpg.dto.SetTokenLightCommand;
import se.eris.rrpg.remoterpg.dto.SetTokenStateCommand;
import se.eris.rrpg.remoterpg.dto.SetTurnCommand;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.dto.SettingsChange;
import se.eris.rrpg.remoterpg.dto.SheetRollCommand;
import se.eris.rrpg.remoterpg.dto.SplitEntryCommand;
import se.eris.rrpg.remoterpg.dto.StatesCommand;
import se.eris.rrpg.remoterpg.dto.StyleStrokesCommand;
import se.eris.rrpg.remoterpg.dto.StyleWallsCommand;
import se.eris.rrpg.remoterpg.dto.SwapEntriesCommand;
import se.eris.rrpg.remoterpg.dto.TakeStairsCommand;
import se.eris.rrpg.remoterpg.dto.TemplateClearCommand;
import se.eris.rrpg.remoterpg.dto.TemplateCommand;
import se.eris.rrpg.remoterpg.dto.TravelCommand;
import se.eris.rrpg.remoterpg.dto.TravelHexes;
import se.eris.rrpg.remoterpg.dto.TravelPartyDto;
import se.eris.rrpg.remoterpg.dto.TravelSiteDto;
import se.eris.rrpg.remoterpg.dto.TurnsCommand;
import se.eris.rrpg.remoterpg.dto.UndoIdCommand;
import se.eris.rrpg.remoterpg.dto.UpdateClockCommand;
import se.eris.rrpg.remoterpg.dto.UpdateHandoutCommand;
import se.eris.rrpg.remoterpg.dto.UpdateNoteCommand;
import se.eris.rrpg.remoterpg.dto.UpdateObjectCommand;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.security.LoginDetails;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.ClockCommands;
import se.eris.rrpg.remoterpg.service.CombatTracker;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.DragSnapshots;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.FloorCommands;
import se.eris.rrpg.remoterpg.service.HandoutCommands;
import se.eris.rrpg.remoterpg.service.LimitReachedException;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.RollRefusedException;
import se.eris.rrpg.remoterpg.service.SafetyCards;
import se.eris.rrpg.remoterpg.service.SheetRolls;
import se.eris.rrpg.remoterpg.service.StairsCommands;
import se.eris.rrpg.remoterpg.service.StoredPositions.Kind;
import se.eris.rrpg.remoterpg.service.TableSignals;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TravelMaps;
import se.eris.rrpg.remoterpg.service.PartyPeople;
import se.eris.rrpg.remoterpg.service.TravelParties;
import se.eris.rrpg.remoterpg.service.TurnTracker;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.store.DatabaseAway;

import java.security.Principal;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;

/** STOMP commands from clients. Each command is validated by the board's services and then broadcast. */
@Slf4j
@Controller
public class BoardMessageController {

    /** The header of a command to add something, whose id the reply on {@link #ADDED_QUEUE} names. */
    static final String REQUEST_ID_HEADER = "request-id";
    /** Where the tab that added PCs, NPCs or objects is told their ids (see {@link AddedDto}). */
    static final String ADDED_QUEUE = "/queue/added";

    private final TokenCommands tokenCommands;
    private final BoardSettings boardSettings;
    private final TurnTracker turnTracker;
    private final NoteCommands noteCommands;
    private final HandoutCommands handoutCommands;
    private final ClockCommands clockCommands;
    private final ObjectCommands objectCommands;
    private final StairsCommands stairsCommands;
    private final FloorCommands floorCommands;
    private final WallCommands wallCommands;
    private final DrawingCommands drawingCommands;
    private final UndoService undoService;
    private final MapService maps;
    private final CampaignMembers members;
    private final PresenceService presence;
    private final BoardEventPublisher publisher;
    private final DiceRolls dice;
    private final ParticipantSockets sockets;
    private final DragRelays drags;
    /** Relays the positions of a drag under way without the database (see {@link DragSnapshots}). */
    private final DragSnapshots dragSnapshots;
    /** The drags whose positions went out and whose final move has not come yet (see {@link AbandonedDrags}). */
    private final UnfinishedDrags unfinished;
    /** Who waits to follow the game master's view (see {@link GmViewRequests}). */
    private final GmViewRequests gmView;
    /** How often a participant may ping and roll (see {@link CommandThrottles}). */
    private final CommandThrottles throttles;
    /** The fights on the maps. */
    private final CombatTracker combats;
    /** The rolls made from the PCs' and NPCs' sheets. */
    private final SheetRolls sheetRolls;
    /** Who said they are away, and whose hands are up. */
    private final TableSignals signals;
    /** The safety cards played, which never say who played them. */
    private final SafetyCards safetyCards;
    /** Puts right a drag whose move was refused. */
    private final AbandonedDrags abandoned;
    /** The land on the travel maps. */
    private final TravelMaps travelMaps;
    private final TravelParties travelParties;
    private final PartyPeople partyPeople;

    public BoardMessageController(TokenCommands tokenCommands, BoardSettings boardSettings, TurnTracker turnTracker,
                                  NoteCommands noteCommands, ObjectCommands objectCommands,
                                  StairsCommands stairsCommands,
                                  FloorCommands floorCommands, WallCommands wallCommands,
                                  DrawingCommands drawingCommands, UndoService undoService, MapService maps,
                                  CampaignMembers members, PresenceService presence, BoardEventPublisher publisher,
                                  DiceRolls dice, ParticipantSockets sockets, DragRelays drags,
                                  DragSnapshots dragSnapshots, UnfinishedDrags unfinished, GmViewRequests gmView,
                                  CommandThrottles throttles, CombatTracker combats, SheetRolls sheetRolls,
                                  HandoutCommands handoutCommands, TableSignals signals, SafetyCards safetyCards,
                                  ClockCommands clockCommands, AbandonedDrags abandoned, TravelMaps travelMaps,
                                  TravelParties travelParties, PartyPeople partyPeople) {
        this.partyPeople = partyPeople;
        this.travelParties = travelParties;
        this.travelMaps = travelMaps;
        this.abandoned = abandoned;
        this.clockCommands = clockCommands;
        this.combats = combats;
        this.signals = signals;
        this.safetyCards = safetyCards;
        this.handoutCommands = handoutCommands;
        this.sheetRolls = sheetRolls;
        this.gmView = gmView;
        this.throttles = throttles;
        this.dragSnapshots = dragSnapshots;
        this.unfinished = unfinished;
        this.dice = dice;
        this.sockets = sockets;
        this.drags = drags;
        this.tokenCommands = tokenCommands;
        this.boardSettings = boardSettings;
        this.turnTracker = turnTracker;
        this.noteCommands = noteCommands;
        this.objectCommands = objectCommands;
        this.stairsCommands = stairsCommands;
        this.floorCommands = floorCommands;
        this.wallCommands = wallCommands;
        this.drawingCommands = drawingCommands;
        this.undoService = undoService;
        this.maps = maps;
        this.members = members;
        this.presence = presence;
        this.publisher = publisher;
    }

    /**
     * Adds a PC or NPC; with a {@value #REQUEST_ID_HEADER} header, the tab that sent it is told the new token's id (see
     * {@link AddedDto}), to undo adding it.
     */
    @MessageMapping("/session/{sessionId}/map/{mapId}/token/add")
    @SendToUser(destinations = ADDED_QUEUE, broadcast = false)
    public @Nullable AddedDto addToken(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                       @Payload AddTokenCommand cmd,
                                       @Header(name = REQUEST_ID_HEADER, required = false) @Nullable String requestId,
                                       ParticipantPrincipal actor) {
        UUID request = requestId(requestId);
        BoardEvent added = tokenCommands.addToken(actor, sessionId, mapId, cmd);
        publisher.publish(sessionId, added);
        return request == null ? null : AddedDto.of(request, List.of(added));
    }

    /** Copies tokens from other maps; with a request id, as {@link #addToken}, the tab is told the copies' ids. */
    @MessageMapping("/session/{sessionId}/map/{mapId}/token/copy")
    @SendToUser(destinations = ADDED_QUEUE, broadcast = false)
    public @Nullable AddedDto copyTokens(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                         @Payload CopyTokensCommand cmd,
                                         @Header(name = REQUEST_ID_HEADER, required = false) @Nullable String requestId,
                                         ParticipantPrincipal actor) {
        UUID request = requestId(requestId);
        List<BoardEvent> events = tokenCommands.copyTokens(actor, sessionId, mapId, cmd);
        events.forEach(publisher.to(sessionId));
        return request == null ? null : AddedDto.of(request, events);
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/move")
    public void moveToken(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                          @Payload MoveTokenCommand cmd,
                          @Header(SimpMessageHeaderAccessor.SESSION_ID_HEADER) String socketId,
                          ParticipantPrincipal actor) {
        drag(actor, new Dragged(Kind.TOKEN, cmd.tokenId(), cmd.done(), sessionId, mapId, socketId),
                () -> dragSnapshots.relayToken(actor, sessionId, mapId, cmd),
                () -> List.of(tokenCommands.moveToken(actor, sessionId, mapId, cmd)));
        if (cmd.done()) {
            back(sessionId, actor);
        }
    }

    /** One move of a drag of a token, note or object: what is dragged, where, and from which connection. */
    private record Dragged(Kind kind, UUID id, boolean done, UUID sessionId, UUID mapId, String socketId) {
    }

    /**
     * A move of the actor's drag: dropped when it comes too soon after the last one ({@link DragRelays}); else relayed
     * without the database while the drag is under way, when it can be ({@link DragSnapshots}), or stored, and sent to
     * the campaign; then kept as the drag's latest, so a drag that never ends is put back ({@link UnfinishedDrags}).
     */
    private void drag(ParticipantPrincipal actor, Dragged move, Supplier<BoardEvent> relay,
                      Supplier<List<BoardEvent>> store) {
        if (!drags.allow(actor.participantId(), move.id(), move.done())) {
            return;
        }
        try {
            BoardEvent relayed = relay.get();
            if (relayed != null) {
                publisher.publish(move.sessionId(), relayed);
            } else {
                store.get().forEach(publisher.to(move.sessionId()));
            }
        } catch (RuntimeException refused) {
            // Nothing of it went out (it may not even exist): its pace is not kept, as a made-up id would pile up
            drags.forget(actor.participantId(), move.id());
            // A drag under way that cannot go on (or end where it was dropped) ends where the item is stored, so the
            // others stop showing it where the last position under way took it
            try {
                abandoned.refused(actor.participantId(), move.id());
            } catch (RuntimeException e) {
                refused.addSuppressed(e);
            }
            throw refused;
        }
        unfinished.moved(actor.participantId(), move.id(), move.kind(), move.sessionId(), move.mapId(),
                move.socketId(), move.done());
    }

    @MessageMapping("/session/{sessionId}/settings")
    public void updateSettings(@DestinationVariable UUID sessionId, @Payload SettingsChange cmd,
                               ParticipantPrincipal actor) {
        publisher.publish(sessionId, boardSettings.updateSettings(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/assign")
    public void assignOwner(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                            @Payload AssignOwnerCommand cmd, ParticipantPrincipal actor) {
        tokenCommands.assignOwner(actor, sessionId, mapId, cmd).forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/update")
    public void updateToken(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                            @Payload UpdateTokenCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, tokenCommands.updateToken(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/remove")
    public void removeToken(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                            @Payload RemoveTokenCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, tokenCommands.removeToken(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/reveal")
    public void revealToken(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                            @Payload RevealTokenCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, tokenCommands.setTokenRevealed(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/vision")
    public void setVision(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                          @Payload SetVisionCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, tokenCommands.setVision(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/light")
    public void setTokenLight(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                              @Payload SetTokenLightCommand cmd, ParticipantPrincipal actor) {
        tokenCommands.setLight(actor, sessionId, mapId, cmd).forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/elevation")
    public void setTokenElevation(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                  @Payload SetTokenElevationCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, tokenCommands.setElevation(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/light")
    public void setLight(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                         @Payload LightSettings cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.setLight(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/fog/recalculate")
    public void recalculateFog(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               ParticipantPrincipal actor) {
        wallCommands.recalculateFog(actor, sessionId, mapId);
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/fog/reset")
    public void resetExploration(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                 ParticipantPrincipal actor) {
        wallCommands.resetExploration(actor, sessionId, mapId);
    }

    // ---- notes (GM only) ----

    @MessageMapping("/session/{sessionId}/map/{mapId}/note/add")
    public void addNote(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                        @Payload AddNoteCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, noteCommands.addNote(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/note/move")
    public void moveNote(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                         @Payload MoveNoteCommand cmd,
                         @Header(SimpMessageHeaderAccessor.SESSION_ID_HEADER) String socketId,
                         ParticipantPrincipal actor) {
        drag(actor, new Dragged(Kind.NOTE, cmd.noteId(), cmd.done(), sessionId, mapId, socketId),
                () -> dragSnapshots.relayNote(actor, sessionId, mapId, cmd),
                () -> List.of(noteCommands.moveNote(actor, sessionId, mapId, cmd)));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/note/update")
    public void updateNote(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                           @Payload UpdateNoteCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, noteCommands.updateNote(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/note/remove")
    public void removeNote(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                           @Payload RemoveNoteCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, noteCommands.removeNote(actor, sessionId, mapId, cmd));
    }

    // ---- handouts (GM only; on no map) ----

    @MessageMapping("/session/{sessionId}/handout/add")
    public void addHandout(@DestinationVariable UUID sessionId, @Payload AddHandoutCommand cmd,
                           ParticipantPrincipal actor) {
        publisher.publish(sessionId, handoutCommands.add(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/handout/update")
    public void updateHandout(@DestinationVariable UUID sessionId, @Payload UpdateHandoutCommand cmd,
                              ParticipantPrincipal actor) {
        publisher.publish(sessionId, handoutCommands.update(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/handout/open")
    public void openHandout(@DestinationVariable UUID sessionId, @Payload OpenHandoutCommand cmd,
                            ParticipantPrincipal actor) {
        publisher.publish(sessionId, handoutCommands.open(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/handout/remove")
    public void removeHandout(@DestinationVariable UUID sessionId, @Payload RemoveHandoutCommand cmd,
                              ParticipantPrincipal actor) {
        publisher.publish(sessionId, handoutCommands.remove(actor, sessionId, cmd));
    }

    // ---- clocks (made, changed and deleted by the GM; on no map; filled over REST, see ClockController) ----

    @MessageMapping("/session/{sessionId}/clock/add")
    public void addClock(@DestinationVariable UUID sessionId, @Payload AddClockCommand cmd,
                         ParticipantPrincipal actor) {
        publisher.publish(sessionId, clockCommands.add(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/clock/update")
    public void updateClock(@DestinationVariable UUID sessionId, @Payload UpdateClockCommand cmd,
                            ParticipantPrincipal actor) {
        publisher.publish(sessionId, clockCommands.update(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/clock/remove")
    public void removeClock(@DestinationVariable UUID sessionId, @Payload RemoveClockCommand cmd,
                            ParticipantPrincipal actor) {
        publisher.publish(sessionId, clockCommands.remove(actor, sessionId, cmd));
    }

    /** Adds an object; with a request id, as {@link #addToken}, the tab is told the new object's id. */
    @MessageMapping("/session/{sessionId}/map/{mapId}/object/add")
    @SendToUser(destinations = ADDED_QUEUE, broadcast = false)
    public @Nullable AddedDto addObject(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                        @Payload AddObjectCommand cmd,
                                        @Header(name = REQUEST_ID_HEADER, required = false) @Nullable String requestId,
                                        ParticipantPrincipal actor) {
        UUID request = requestId(requestId);
        BoardEvent added = objectCommands.addObject(actor, sessionId, mapId, cmd);
        publisher.publish(sessionId, added);
        return request == null ? null : AddedDto.of(request, List.of(added));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/object/move")
    public void moveObject(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                           @Payload MoveObjectCommand cmd,
                           @Header(SimpMessageHeaderAccessor.SESSION_ID_HEADER) String socketId,
                           ParticipantPrincipal actor) {
        drag(actor, new Dragged(Kind.OBJECT, cmd.objectId(), cmd.done(), sessionId, mapId, socketId),
                () -> dragSnapshots.relayObject(actor, sessionId, mapId, cmd),
                () -> objectCommands.moveObject(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/object/update")
    public void updateObject(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                             @Payload UpdateObjectCommand cmd, ParticipantPrincipal actor) {
        objectCommands.updateObject(actor, sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    /** GM only: joins two places of the map with stairs (see {@link StairsCommands#make}). */
    @MessageMapping("/session/{sessionId}/map/{mapId}/stairs/make")
    public void makeStairs(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                           @Payload MakeStairsCommand cmd, ParticipantPrincipal actor) {
        stairsCommands.make(actor, sessionId, mapId, cmd).forEach(publisher.to(sessionId));
    }

    /** Takes a PC or NPC up or down the stairs it stands on (see {@link StairsCommands#take}). */
    @MessageMapping("/session/{sessionId}/map/{mapId}/stairs/take")
    public void takeStairs(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                           @Payload TakeStairsCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, stairsCommands.take(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/object/duplicate")
    public void duplicateObject(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                @Payload DuplicateObjectCommand cmd, ParticipantPrincipal actor) {
        objectCommands.duplicateObject(actor, sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/object/reorder")
    public void reorderObjects(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               @Payload ReorderObjectsCommand cmd, ParticipantPrincipal actor) {
        objectCommands.reorderObjects(actor, sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/object/remove")
    public void removeObject(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                             @Payload RemoveObjectCommand cmd, ParticipantPrincipal actor) {
        objectCommands.removeObject(actor, sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/floor/add")
    public void addFloor(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                         @Payload FloorCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, floorCommands.addFloor(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/floor/update")
    public void updateFloor(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                            @Payload FloorCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, floorCommands.updateFloor(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/floor/reorder")
    public void reorderFloors(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                              @Payload ReorderFloorsCommand cmd, ParticipantPrincipal actor) {
        floorCommands.reorderFloors(actor, sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/floor/remove")
    public void removeFloor(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                            @Payload RemoveFloorCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, floorCommands.removeFloor(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/add")
    public void addWall(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                        @Payload AddWallCommand cmd, ParticipantPrincipal actor) {
        wallCommands.addWall(actor, sessionId, mapId, cmd).forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/add-many")
    public void addWalls(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                         @Payload AddWallsCommand cmd, ParticipantPrincipal actor) {
        wallCommands.addWalls(actor, sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/toggle")
    public void toggleDoor(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                           @Payload WallIdCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, wallCommands.toggleDoor(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/reveal")
    public void revealSecretDoor(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                 @Payload WallIdCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, wallCommands.revealSecretDoor(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/hide")
    public void hideSecretDoor(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               @Payload WallIdCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, wallCommands.hideSecretDoor(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/erase-piece")
    public void eraseWallPiece(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               @Payload EraseWallPieceCommand cmd, ParticipantPrincipal actor) {
        wallCommands.eraseWallPiece(actor, sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/erase-parts")
    public void eraseWallParts(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               @Payload EraseWallPartsCommand cmd, ParticipantPrincipal actor) {
        wallCommands.eraseWallParts(actor, sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/style")
    public void styleWalls(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                           @Payload StyleWallsCommand cmd, ParticipantPrincipal actor) {
        wallCommands.styleWalls(actor, sessionId, mapId, cmd).forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/move")
    public void moveWalls(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                          @Payload MoveWallsCommand cmd, ParticipantPrincipal actor) {
        wallCommands.moveWalls(actor, sessionId, mapId, cmd).forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/place")
    public void placeWalls(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                           @Payload PlaceWallsCommand cmd, ParticipantPrincipal actor) {
        wallCommands.placeWalls(actor, sessionId, mapId, cmd).forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/remove")
    public void removeWall(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                           @Payload WallIdCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, wallCommands.removeWall(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/stroke/add")
    public void addStroke(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                          @Payload AddStrokeCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, drawingCommands.addStroke(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/stroke/style")
    public void styleStrokes(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                             @Payload StyleStrokesCommand cmd, ParticipantPrincipal actor) {
        drawingCommands.styleStrokes(actor, sessionId, mapId, cmd).forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/stroke/move")
    public void moveStrokes(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                            @Payload MoveStrokesCommand cmd, ParticipantPrincipal actor) {
        drawingCommands.moveStrokes(actor, sessionId, mapId, cmd).forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/stroke/place")
    public void placeStrokes(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                             @Payload PlaceStrokesCommand cmd, ParticipantPrincipal actor) {
        drawingCommands.placeStrokes(actor, sessionId, mapId, cmd).forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/stroke/erase")
    public void eraseStroke(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                            @Payload EraseStrokeCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, drawingCommands.eraseStroke(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/stroke/erase-along")
    public void eraseAlong(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                           @Payload EraseAlongCommand cmd, ParticipantPrincipal actor) {
        drawingCommands.eraseAlong(actor, sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/stroke/clear")
    public void clearStrokes(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                             @Payload(required = false) UndoIdCommand cmd, ParticipantPrincipal actor) {
        BoardEvent event = drawingCommands.clearStrokes(actor, sessionId, mapId, undoIdOf(cmd));
        publisher.publish(sessionId, event);
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/stroke/clear-players")
    public void clearPlayerStrokes(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                   @Payload(required = false) UndoIdCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, drawingCommands.clearPlayerStrokes(actor, sessionId, mapId, undoIdOf(cmd)));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/stroke/clear-mine")
    public void clearMyStrokes(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               @Payload(required = false) UndoIdCommand cmd, ParticipantPrincipal actor) {
        drawingCommands.clearMyStrokes(actor, sessionId, mapId, undoIdOf(cmd))
                .forEach(publisher.to(sessionId));
    }

    /** Puts back what the sender deleted with an undo id; see {@link UndoService#restore}. */
    @MessageMapping("/session/{sessionId}/undo/restore")
    public void restore(@DestinationVariable UUID sessionId, @Payload RestoreCommand cmd, ParticipantPrincipal actor) {
        undoService.restore(actor, sessionId, cmd).forEach(publisher.to(sessionId));
    }

    private static @Nullable UUID undoIdOf(@Nullable UndoIdCommand cmd) {
        return cmd == null ? null : cmd.undoId();
    }

    /**
     * The request id of a command to add something, read before it is carried out: one that is no id makes the command
     * invalid (a 400, as a body that cannot be read), not the server's fault.
     */
    static @Nullable UUID requestId(@Nullable String header) {
        if (header == null) {
            return null;
        }
        try {
            return UUID.fromString(header);
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid command");
        }
    }

    // ---- maps ----

    @MessageMapping("/session/{sessionId}/maps/add")
    public void addMap(@DestinationVariable UUID sessionId, @Payload AddMapCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.addMap(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/paint")
    public void paintTravelMap(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               @Payload TravelHexes painted, ParticipantPrincipal actor) {
        publisher.publish(sessionId, travelMaps.paint(actor, sessionId, mapId, painted));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/picture")
    public void setTravelPicture(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                 @Payload TravelPicture picture, ParticipantPrincipal actor) {
        publisher.publish(sessionId, travelMaps.setPicture(actor, sessionId, mapId, picture));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/explore")
    public void exploreHexes(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                             @Payload ExploreHexesCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, travelMaps.explore(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/party")
    public void placeParty(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                           @Payload PlacePartyCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, travelMaps.placeParty(actor, sessionId, mapId, cmd));
    }

    /** A player suggests a route, a few at once and then slowly, as every board draws each. */
    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/suggest")
    public void suggestRoute(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                             @Payload TravelCommand route, ParticipantPrincipal actor) {
        throttles.suggested(actor.participantId());
        publisher.publish(sessionId, travelMaps.suggest(actor, sessionId, mapId, route));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/dismiss")
    public void dismissRoute(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                             @Payload DismissSuggestionCommand cmd, ParticipantPrincipal actor) {
        BoardEvent dismissed = travelMaps.dismiss(actor, sessionId, mapId, cmd);
        if (dismissed != null) {
            publisher.publish(sessionId, dismissed);
        }
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/party-look")
    public void setPartyLook(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                             @Payload PartyLookCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, travelParties.setLook(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/party/add")
    public void addParty(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                         @Payload TravelPartyDto cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, travelParties.add(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/party/remove")
    public void removeParty(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                            @Payload RemovePartyCommand cmd, ParticipantPrincipal actor) {
        travelParties.remove(actor, sessionId, mapId, cmd).forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/party/member")
    public void joinParty(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                          @Payload PartyMemberCommand cmd, ParticipantPrincipal actor) {
        travelParties.join(actor, sessionId, mapId, cmd).forEach(publisher.to(sessionId));
    }

    /** A new PC or NPC in a party; with a request id, as {@link #addToken}, the tab is told its id. */
    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/party/people/add")
    @SendToUser(destinations = ADDED_QUEUE, broadcast = false)
    public @Nullable AddedDto addToParty(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                         @Payload AddToPartyCommand cmd,
                                         @Header(name = REQUEST_ID_HEADER, required = false) @Nullable String requestId,
                                         ParticipantPrincipal actor) {
        return inParty(sessionId, requestId, () -> partyPeople.add(actor, sessionId, mapId, cmd));
    }

    /** PCs and NPCs of other maps in a party too; with a request id, as {@link #addToken}. */
    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/party/people/bring")
    @SendToUser(destinations = ADDED_QUEUE, broadcast = false)
    public @Nullable AddedDto bringToParty(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                           @Payload BringToPartyCommand cmd,
                                           @Header(name = REQUEST_ID_HEADER, required = false) @Nullable String requestId,
                                           ParticipantPrincipal actor) {
        return inParty(sessionId, requestId, () -> partyPeople.bring(actor, sessionId, mapId, cmd));
    }

    private @Nullable AddedDto inParty(UUID sessionId, @Nullable String requestId,
                                       Supplier<List<BoardEvent>> change) {
        UUID request = requestId(requestId);
        List<BoardEvent> events = change.get();
        events.forEach(publisher.to(sessionId));
        return request == null ? null : AddedDto.of(request, events);
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/party/hidden")
    public void hideParty(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                          @Payload HidePartyCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, travelParties.hide(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/party/behind")
    public void setPartyBehind(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               @Payload PartyTimeCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, travelParties.setBehind(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/rules")
    public void setTravelRules(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               @Payload TravelRules rules, ParticipantPrincipal actor) {
        publisher.publish(sessionId, travelMaps.setRules(actor, sessionId, mapId, rules));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/site")
    public void saveSite(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                         @Payload TravelSiteDto site, ParticipantPrincipal actor) {
        publisher.publish(sessionId, travelMaps.saveSite(actor, sessionId, mapId, site));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/site/add")
    public void addSite(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                        @Payload TravelSiteDto site, ParticipantPrincipal actor) {
        publisher.publish(sessionId, travelMaps.addSite(actor, sessionId, mapId, site));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/site/move")
    public void moveSite(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                         @Payload MoveSiteCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, travelMaps.moveSite(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/site/hidden")
    public void hideSite(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                         @Payload HideSiteCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, travelMaps.hideSite(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/travel/site/remove")
    public void removeSite(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                           @Payload RemoveSiteCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, travelMaps.removeSite(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/maps/reorder")
    public void reorderMaps(@DestinationVariable UUID sessionId, @Payload ReorderMapsCommand cmd,
                            ParticipantPrincipal actor) {
        maps.reorderMaps(actor, sessionId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/rename")
    public void renameMap(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                          @Payload RenameMapCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.renameMap(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/reveal")
    public void revealMap(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                          @Payload RevealMapCommand cmd, ParticipantPrincipal actor) {
        maps.setRevealed(actor, sessionId, mapId, cmd).forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/grid")
    public void setGrid(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                        @Payload GridCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.setGridVisible(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/hatching")
    public void setHatching(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                            @Payload HatchingCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.setHatching(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/hatching-color")
    public void setHatchingColor(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                 @Payload HatchingColorCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.setHatchingColor(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/scale")
    public void setScale(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                         @Payload MapScaleCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.setScale(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/elevation-limits")
    public void setElevationLimits(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                   @Payload MapElevationLimitsCommand cmd, ParticipantPrincipal actor) {
        tokenCommands.setElevationLimits(actor, sessionId, mapId, cmd).forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/grid-shape")
    public void setGridShape(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                             @Payload MapGridCommand cmd, ParticipantPrincipal actor) {
        tokenCommands.setGridShape(actor, sessionId, mapId, cmd).forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token-snap")
    public void setTokenSnap(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                             @Payload MapTokenSnapCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.setTokenSnap(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/walls-stop-tokens")
    public void setWallsStopTokens(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                   @Payload MapWallsStopCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.setWallsStopTokens(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/grid-color")
    public void setGridColor(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                             @Payload GridColorCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.setGridColor(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/background-color")
    public void setBackgroundColor(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                   @Payload BackgroundColorCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.setBackgroundColor(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/default-vision")
    public void setDefaultVision(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                 @Payload DefaultVisionCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.setDefaultVision(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/placement-areas")
    public void setPlacementAreas(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                  @Payload PlacementAreasCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.setPlacementAreas(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/turns")
    public void setTurnsEnabled(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                @Payload TurnsCommand cmd, ParticipantPrincipal actor) {
        turnTracker.setTurnsEnabled(actor, sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/turn/next")
    public void nextTurn(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                         ParticipantPrincipal actor) {
        turnTracker.nextTurn(actor, sessionId, mapId)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/turn/set")
    public void setTurn(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                        @Payload SetTurnCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, turnTracker.setTurn(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/acted")
    public void setActed(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                         @Payload SetActedCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, turnTracker.setActed(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/states")
    public void setStatesEnabled(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                 @Payload StatesCommand cmd, ParticipantPrincipal actor) {
        turnTracker.setStatesEnabled(actor, sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/state")
    public void setTokenState(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                              @Payload SetTokenStateCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, turnTracker.setTokenState(actor, sessionId, mapId, cmd));
    }

    // ---- fights (initiative) ----

    @MessageMapping("/session/{sessionId}/map/{mapId}/combat/start")
    public void startCombat(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                            @Payload CombatEntriesCommand cmd, ParticipantPrincipal actor) {
        fight(sessionId, actor, () -> combats.start(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/combat/end")
    public void endCombat(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                          ParticipantPrincipal actor) {
        fight(sessionId, actor, () -> combats.end(actor, sessionId, mapId));
    }

    /**
     * Rolls initiative. A player's rolls that come too fast are refused, counted together with their dice rolls (see
     * {@link CommandThrottles#roll}).
     */
    @MessageMapping("/session/{sessionId}/map/{mapId}/combat/roll")
    public void rollInitiative(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               @Payload RollInitiativeCommand cmd, ParticipantPrincipal actor) {
        if (!actor.isGm()) {
            throttles.roll(actor.participantId());
        }
        fight(sessionId, actor, () -> combats.roll(actor, sessionId, mapId, cmd));
        back(sessionId, actor);
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/combat/value")
    public void setInitiative(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                              @Payload SetInitiativeCommand cmd, ParticipantPrincipal actor) {
        fight(sessionId, actor, () -> combats.setValue(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/combat/begin")
    public void beginRound(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                           ParticipantPrincipal actor) {
        fight(sessionId, actor, () -> combats.begin(actor, sessionId, mapId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/combat/next")
    public void nextCombatTurn(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               @Payload CombatEntryCommand cmd, ParticipantPrincipal actor) {
        fight(sessionId, actor, () -> combats.next(actor, sessionId, mapId, cmd));
        back(sessionId, actor);
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/combat/previous")
    public void previousCombatTurn(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                   ParticipantPrincipal actor) {
        fight(sessionId, actor, () -> combats.previous(actor, sessionId, mapId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/combat/new-round")
    public void newCombatRound(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               ParticipantPrincipal actor) {
        fight(sessionId, actor, () -> combats.newRound(actor, sessionId, mapId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/combat/move")
    public void moveCombatEntry(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                @Payload MoveEntryCommand cmd, ParticipantPrincipal actor) {
        fight(sessionId, actor, () -> combats.move(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/combat/hold")
    public void holdTurn(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                         @Payload CombatEntryCommand cmd, ParticipantPrincipal actor) {
        fight(sessionId, actor, () -> combats.hold(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/combat/act-now")
    public void actNow(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                       @Payload ActNowCommand cmd, ParticipantPrincipal actor) {
        fight(sessionId, actor, () -> combats.actNow(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/combat/add")
    public void addCombatEntries(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                 @Payload CombatEntriesCommand cmd, ParticipantPrincipal actor) {
        fight(sessionId, actor, () -> combats.add(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/combat/remove")
    public void removeCombatEntry(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                  @Payload CombatEntryCommand cmd, ParticipantPrincipal actor) {
        fight(sessionId, actor, () -> combats.remove(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/combat/group")
    public void groupCombatEntries(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                   @Payload GroupEntriesCommand cmd, ParticipantPrincipal actor) {
        fight(sessionId, actor, () -> combats.group(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/combat/split")
    public void splitCombatEntry(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                 @Payload SplitEntryCommand cmd, ParticipantPrincipal actor) {
        fight(sessionId, actor, () -> combats.split(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/combat/swap")
    public void swapCombatEntries(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                  @Payload SwapEntriesCommand cmd, ParticipantPrincipal actor) {
        fight(sessionId, actor, () -> combats.swap(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/combat/card")
    public void chooseCombatCard(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                 @Payload ChooseCardCommand cmd, ParticipantPrincipal actor) {
        fight(sessionId, actor, () -> combats.chooseCard(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/combat/keep-card")
    public void keepCombatCard(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               @Payload KeepCardCommand cmd, ParticipantPrincipal actor) {
        fight(sessionId, actor, () -> combats.keepCard(actor, sessionId, mapId, cmd));
    }

    /** Does a fight's command, unless the participant gives them too fast (each adds to its log), and sends it. */
    private void fight(UUID sessionId, ParticipantPrincipal actor, Supplier<CombatTracker.Change> command) {
        throttles.logged(actor.participantId());
        publish(sessionId, command.get());
    }

    /**
     * Sends what a fight's command changed, then the rolls it made, which go into the dice log now that the change is
     * saved (hidden ones to the GM only, see {@link BoardEventPublisher#publishRoll}).
     */
    private void publish(UUID sessionId, CombatTracker.Change change) {
        change.events().forEach(publisher.to(sessionId));
        for (RollDto roll : change.rolls()) {
            publisher.publishRoll(sessionId, BoardEvent.rolled(dice.log(sessionId, roll)));
        }
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/image-scale")
    public void setImageScale(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                              @Payload ImageScaleCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.setImageScale(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/image-offset")
    public void setImageOffset(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               @Payload ImageOffsetCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.setImageOffset(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/grid-opacity")
    public void setGridOpacity(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               @Payload GridOpacityCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.setGridOpacity(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/size")
    public void resizeMap(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                          @Payload ResizeMapCommand cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.resizeMap(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/fit-to-picture")
    public void fitBoardToPicture(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                  ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.fitBoardToPicture(actor, sessionId, mapId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/fog-settings")
    public void updateFogSettings(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                  @Payload FogSettings cmd, ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.updateFogSettings(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/remove")
    public void removeMap(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                          ParticipantPrincipal actor) {
        publisher.publish(sessionId, maps.removeMap(actor, sessionId, mapId));
    }

    // ---- presence ----

    /**
     * A client's heartbeat, saying whether its board is shown. Keeps the sender counted as present; the first ping
     * announces them as connected. It is from a login of the campaign: {@link InboundGuard} drops any command for
     * another one. An older client sends no body: its board counts as shown.
     */
    @MessageMapping("/session/{sessionId}/ping")
    public void ping(@DestinationVariable UUID sessionId, @Payload(required = false) HeartbeatCommand cmd,
                     ParticipantPrincipal actor) {
        presence.ping(sessionId, actor.participantId(), cmd != null && cmd.isHidden());
    }

    // ---- the people at the table ----

    /** Anyone says they are away for a moment, or back (see {@link TableSignals}). */
    @MessageMapping("/session/{sessionId}/away")
    public void setAway(@DestinationVariable UUID sessionId, @Payload AwayCommand cmd, ParticipantPrincipal actor) {
        signals.setAway(actor, sessionId, cmd.away()).ifPresent(publisher.to(sessionId));
    }

    /** Anyone raises their hand, or lowers it. */
    @MessageMapping("/session/{sessionId}/hand")
    public void raiseHand(@DestinationVariable UUID sessionId, @Payload HandCommand cmd, ParticipantPrincipal actor) {
        signals.raiseHand(actor, sessionId, cmd.up()).ifPresent(publisher.to(sessionId));
    }

    /** A GM lowers somebody's hand, or every hand; anyone else only their own. */
    @MessageMapping("/session/{sessionId}/hand/lower")
    public void lowerHand(@DestinationVariable UUID sessionId, @Payload LowerHandCommand cmd,
                          ParticipantPrincipal actor) {
        signals.lowerHand(actor, sessionId, cmd.participantId()).ifPresent(publisher.to(sessionId));
    }

    /**
     * Anyone plays the safety card (see {@link SafetyCards}). Sent over this connection, never over HTTP, whose
     * requests a proxy may log with who sent them; nothing here logs or sends who played it.
     */
    @MessageMapping("/session/{sessionId}/safety")
    public void playSafetyCard(@DestinationVariable UUID sessionId, @Payload SafetyCardCommand cmd,
                               ParticipantPrincipal actor) {
        safetyCards.play(actor, sessionId, cmd.kind()).ifPresent(publisher.to(sessionId));
    }

    /** A GM got a safety card: it goes for every GM, and the players are told. */
    @MessageMapping("/session/{sessionId}/safety/got")
    public void gotSafetyCard(@DestinationVariable UUID sessionId, @Payload SafetyCardGotCommand cmd,
                              ParticipantPrincipal actor) {
        safetyCards.got(actor, sessionId, cmd.id()).ifPresent(publisher.to(sessionId));
    }

    /** The actor did something at the table (rolled, moved a token, ended a turn): they are not away any more. */
    private void back(UUID sessionId, ParticipantPrincipal actor) {
        signals.back(sessionId, actor.participantId()).ifPresent(publisher.to(sessionId));
    }

    /**
     * GM only: removes a player and unassigns their tokens to the GM. The player's open connections are closed once the
     * removal is announced, so they stop getting the game's events; their login no longer works for a new one.
     */
    @MessageMapping("/session/{sessionId}/participant/{participantId}/remove")
    public void removeParticipant(@DestinationVariable UUID sessionId, @DestinationVariable UUID participantId,
                                  ParticipantPrincipal actor, Principal user) {
        List<BoardEvent> events = members.removeParticipant(actor, signedInUserOf(user), sessionId, participantId);
        try {
            events.forEach(publisher.to(sessionId));
        } finally {
            // Closed even if announcing it failed: the removal is saved, and an open connection would go on.
            sockets.close(participantId);
        }
    }

    /**
     * Owner: makes a participant a GM or a player. Their open connections are closed once it is announced, so they
     * come back in their new role (a GM's connection carries what a player may not see).
     */
    @MessageMapping("/session/{sessionId}/participant/{participantId}/role")
    public void setRole(@DestinationVariable UUID sessionId, @DestinationVariable UUID participantId,
                        @Payload SetRoleCommand cmd, ParticipantPrincipal actor, Principal user) {
        List<BoardEvent> changed = members.setRole(actor, signedInUserOf(user), sessionId, participantId, cmd.role());
        try {
            changed.forEach(publisher.to(sessionId));
        } finally {
            // Closed even if announcing it failed: the role is saved, and the old connection carries the old role.
            sockets.close(participantId, ParticipantSockets.ROLE_CHANGED);
        }
    }

    /**
     * Owner: offers the campaign to another GM who has an account, who answers on the board or on the home page (see
     * {@link se.eris.rrpg.remoterpg.web.OwnCampaignController}).
     */
    @MessageMapping("/session/{sessionId}/participant/{participantId}/offer")
    public void offerOwnership(@DestinationVariable UUID sessionId, @DestinationVariable UUID participantId,
                               ParticipantPrincipal actor, Principal user) {
        UUID signedIn = signedInUserOf(user);
        if (signedIn != null) { // nobody signed in is refused
            throttles.offered(signedIn);
        }
        members.offerOwnership(actor, signedIn, sessionId, participantId)
                .forEach(publisher.to(sessionId));
    }

    /** Owner: takes back the offer of the campaign that waits for an answer. */
    @MessageMapping("/session/{sessionId}/offer/withdraw")
    public void withdrawOffer(@DestinationVariable UUID sessionId, ParticipantPrincipal actor, Principal user) {
        members.withdrawOffer(actor, signedInUserOf(user), sessionId).forEach(publisher.to(sessionId));
    }

    /** The user signed in on the connection's browser as it opened (see {@link LoginDetails}); null for nobody. */
    private static @Nullable UUID signedInUserOf(Principal user) {
        return Principals.detailsOf(user).map(LoginDetails::signedInUserId).orElse(null);
    }

    // ---- pings ----

    /**
     * Anyone points at a spot on a map. Not stored; players only get pings on maps shown to them (see PlayerFilter).
     * A participant's pings closer together than {@link CommandThrottles#PING_INTERVAL_MS} are dropped, so holding
     * Alt and clicking cannot flood the table.
     */
    @MessageMapping("/session/{sessionId}/map/{mapId}/ping")
    public void ping(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload PingCommand cmd,
                     ParticipantPrincipal actor) {
        BoardEvent event = drawingCommands.ping(actor, sessionId, mapId, cmd);
        if (throttles.ping(actor.participantId())) {
            publisher.publish(sessionId, event);
        }
    }

    /** Somebody measures with the ruler; sent on to those who may see it, never stored. */
    @MessageMapping("/session/{sessionId}/map/{mapId}/measure")
    public void measure(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                        @Payload MeasureCommand cmd, ParticipantPrincipal actor) {
        BoardEvent event = drawingCommands.measure(actor, sessionId, mapId, cmd);
        if (throttles.measure(actor.participantId(), cmd.isEnded() || cmd.cleared())) {
            publisher.publish(sessionId, event);
        }
    }

    /**
     * Somebody places an area template, or takes theirs away; sent on to those who may see it, never stored. A placed
     * one is sent again now and then while its placer is on the board, for those who came later.
     */
    @MessageMapping("/session/{sessionId}/map/{mapId}/template")
    public void template(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                         @Payload TemplateCommand cmd, ParticipantPrincipal actor) {
        BoardEvent event = drawingCommands.template(actor, sessionId, mapId, cmd);
        if (throttles.template(actor.participantId(), cmd.isEnded() || cmd.cleared())) {
            publisher.publish(sessionId, event);
        }
    }

    /** A game master takes away another's area template; sent on to those who saw it. */
    @MessageMapping("/session/{sessionId}/map/{mapId}/template/clear")
    public void clearTemplate(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                              @Payload TemplateClearCommand cmd, ParticipantPrincipal actor) {
        BoardEvent event = drawingCommands.clearTemplate(actor, sessionId, mapId, cmd);
        if (throttles.template(actor.participantId(), true)) {
            publisher.publish(sessionId, event);
        }
    }

    // ---- dice ----

    /**
     * Anyone rolls dice; everybody sees the result, or for a hidden roll only the game master and the roller. Rolls
     * that come too fast are refused (see {@link CommandThrottles#roll}). A refusal names the roll by the id its client
     * gave it.
     */
    @MessageMapping("/session/{sessionId}/roll")
    public void roll(@DestinationVariable UUID sessionId, @Payload RollCommand cmd, ParticipantPrincipal actor) {
        try {
            throttles.roll(actor.participantId());
            publisher.publishRoll(sessionId, BoardEvent.rolled(dice.roll(actor, sessionId, cmd)));
        } catch (RollRefusedException e) {
            throw e.of(cmd.id());
        }
        back(sessionId, actor);
    }

    /**
     * Rolls from a PC/NPC's sheet (see {@link SheetRolls#roll}): the GM from every sheet, a player from those of their
     * own PCs. Throttled as other rolls are.
     */
    @MessageMapping("/session/{sessionId}/sheet-roll")
    public void sheetRoll(@DestinationVariable UUID sessionId, @Payload SheetRollCommand cmd,
                          ParticipantPrincipal actor) {
        throttles.roll(actor.participantId());
        publisher.publishRoll(sessionId, BoardEvent.rolled(sheetRolls.roll(actor, sessionId, cmd)));
        back(sessionId, actor);
    }

    /** The GM shows a hidden roll to everybody (see {@link DiceRolls#reveal}). */
    @MessageMapping("/session/{sessionId}/reveal-roll")
    public void revealRoll(@DestinationVariable UUID sessionId, @Payload RevealRollCommand cmd,
                           ParticipantPrincipal actor) {
        publisher.publishRoll(sessionId, BoardEvent.rolled(dice.reveal(actor, sessionId, cmd.id())));
    }

    // ---- show GM view ----

    /** A player asks where the game master is looking (see {@link GmViewRequests#request}). */
    @MessageMapping("/session/{sessionId}/gm-view/request")
    public void requestGmView(@DestinationVariable UUID sessionId, ParticipantPrincipal actor) {
        gmView.request(actor, sessionId);
    }

    /** The game master shares their view with those who asked (see {@link GmViewRequests#share}). */
    @MessageMapping("/session/{sessionId}/gm-view/publish")
    public void publishGmView(@DestinationVariable UUID sessionId, @Payload GmView cmd, ParticipantPrincipal actor) {
        gmView.share(actor, sessionId, cmd);
    }

    // Errors go only to the tab (WebSocket session) that sent the command, not to every tab of the participant.

    @MessageExceptionHandler(ResponseStatusException.class)
    @SendToUser(destinations = "/queue/errors", broadcast = false)
    public @NonNull ErrorMessage onRejected(ResponseStatusException e) {
        if (e instanceof RollRefusedException refused) {
            return new ErrorMessage(e.getStatusCode().value(), e.getReason(), true, refused.rollId(),
                    LimitReachedException.in(e));
        }
        return new ErrorMessage(e.getStatusCode().value(), e.getReason(), false, null, LimitReachedException.in(e));
    }

    /** A command that cannot be read or is not valid: the client's mistake, logged only when debugging. */
    @MessageExceptionHandler({MessageConversionException.class, MethodArgumentNotValidException.class,
            MethodArgumentTypeMismatchException.class})
    @SendToUser(destinations = "/queue/errors", broadcast = false)
    public @NonNull ErrorMessage onMalformed(Exception e) {
        log.debug("Malformed board command: {}", e.getMessage());
        return new ErrorMessage(400, "Invalid command");
    }

    /**
     * Anything else is the server's fault, not the command's (the database, say): a 500, as over HTTP, so the client
     * does not take it for a command it should not have sent. It loads the board again either way. While the database
     * is away it is told so, as over HTTP: a 503.
     */
    @MessageExceptionHandler(Exception.class)
    @SendToUser(destinations = "/queue/errors", broadcast = false)
    public @NonNull ErrorMessage onError(Exception e) {
        return answerTo(e);
    }

    /** What the sender of a command that failed is told, also of one that failed before it came here. */
    static @NonNull ErrorMessage answerTo(Exception e) {
        if (DatabaseAway.gaveNoConnection(e)) {
            log.debug("A board command needs the database, which is away"); // DatabaseWatch logs the outage
            return new ErrorMessage(503, DatabaseAway.CANNOT_SAVE);
        }
        log.warn("Failed to handle board command", e);
        return new ErrorMessage(500, SERVER_FAULT);
    }

    /** What the client is told of a fault of the server's. */
    static final String SERVER_FAULT = "The server could not do that; the board is loaded again";
}
