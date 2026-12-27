package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Builder;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.BoardPoint;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.Resource;
import se.eris.rrpg.remoterpg.domain.Rest;
import se.eris.rrpg.remoterpg.domain.SheetField;
import se.eris.rrpg.remoterpg.domain.StatModifierStyle;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Broadcast on the board topics. Only the fields relevant for the event type are set.
 * {@code mapId} tells which map an event concerns (null for campaign wide events). {@code settled} is false for
 * in-flight drag updates that have not been persisted yet.
 * {@code states} is the campaign's new list of PC/NPC states, {@code hitPoints} its new hit point settings,
 * {@code stats} its new list of stats (and {@code statModifierStyle} how modified stats are shown, {@code derivedValues}
 * the values sheets work out from them, {@code tablesProjectIds} the projects whose tables those may roll on, and
 * {@code fields} its attributes), {@code skills} its
 * new list of skills (and {@code trackExperience} whether PCs/NPCs collect experience in them), {@code gear} its
 * library of gear, {@code sheetLayout} how its sheets are laid out (null: the default) and
 * {@code sheetPanelLayout} its Sheet panel (null: as the full sheet). {@code resources} are its resources and
 * {@code rests} its rests, which bring them back. {@code roll} is a roll of
 * the dice; a hidden one goes only to the GM and the roller.
 * {@code combat} is the fight on the map, null once it is over; the players get what they may know of it.
 * {@code combatLog} are lines added to its log, and {@code statesEnded} the states that ran out on the map's tokens.
 * {@code sheet} is a character's changed sheet, which never goes on the players topic: it is sent to
 * the GM and, privately, to the player controlling the PC. Each factory sets only the fields of its event.
 * The GM topic gets every event; the players topic gets a filtered view (see PlayerFilter). {@code playersKnew} is
 * never sent: it tells PlayerFilter that a map hidden or deleted was one the players knew, so they lose it; of any other
 * change to a hidden map they hear nothing, not even that it exists. Likewise a wall the players knew that they know
 * nothing of after the change (a found secret door hidden again) is gone for them, and so is a token, an object, a
 * floor, a drawing or a note they could see before it changed or was deleted: of one they did not they hear nothing.
 * {@code gmOnly} is never sent either: the players get nothing of an event it is set for.
 * {@code handout} is a handout as the GM has it, or as one player gets it, and {@code handoutId} one deleted: those go to
 * the GM topic, and to the players they concern only {@code privately}, which is never sent itself.
 * {@code clock} is a clock made or changed and {@code clockId} one deleted; the players get only shown ones, and lose one
 * hidden from them or deleted that they knew ({@code playersKnew}).
 * {@code signals} are who said they are away and whose hands are up, and {@code safetyCard} a safety card played or
 * got, which never says who played it. {@code lightsOut} are the lights tokens carried that burnt out as the in-game
 * time moved on, on any of the campaign's maps. {@code waypoints} are those of a player's drag of a token under way.
 * {@code stairs} says that a token which moved took stairs. {@code takenTags} are the tags that stairs added to a map
 * lost because two others there have them; only the GMs get those. {@code travel} is what is on a travel map just made,
 * and {@code travelChange} what changed on one, {@code playersTravelChange} what the players are told of that: null when
 * nothing they know changed.
 */
@Builder(toBuilder = true)
public record BoardEvent(EventType type, UUID mapId, TokenDto token, UUID tokenId, boolean settled, StrokeDto stroke,
                         UUID strokeId, List<StrokeDto> strokes, ParticipantDto participant, SessionSettings settings, WallDto wall,
                         UUID wallId, FogUpdate fogUpdate, List<GlowDto> glows, MapDto map, GmView gmView,
                         NoteDto note, UUID noteId, PingDto ping, MeasureDto measure, TemplateDto template,
                         MapObjectDto object,
                         UUID objectId,
                         FloorDto floor, UUID floorId,
                         List<CampaignStateDto> states, HitPointsDto hitPoints, List<CampaignStatDto> stats,
                         CharacterSheetDto sheet, List<CampaignSkillDto> skills, Boolean trackExperience,
                         StatModifierStyle statModifierStyle, List<GearDto> gear,
                         List<DerivedValue> derivedValues, List<UUID> tablesProjectIds, List<SheetField> fields,
                         RollDto roll, CombatDto combat, List<CombatLogLine> combatLog,
                         List<StateEndedDto> statesEnded,
                         String sessionName, SheetLayoutNode sheetLayout,
                         SheetLayoutNode sheetPanelLayout, HandoutDto handout, UUID handoutId,
                         List<Resource> resources, List<Rest> rests, TableSignalsDto signals,
                         SafetyCardDto safetyCard, ClockDto clock, UUID clockId, List<LightOutDto> lightsOut,
                         List<BoardPoint> waypoints,
                         @JsonInclude(JsonInclude.Include.NON_NULL) StairsTakenDto stairs,
                         @JsonInclude(JsonInclude.Include.NON_NULL) List<String> takenTags,
                         @JsonInclude(JsonInclude.Include.NON_NULL) Instant unsavedSince,
                         @JsonInclude(JsonInclude.Include.NON_NULL) OwnerOffer offer,
                         @JsonInclude(JsonInclude.Include.NON_NULL) TravelDto travel,
                         @JsonInclude(JsonInclude.Include.NON_NULL) TravelChange travelChange,
                         @JsonIgnore TravelChange playersTravelChange,
                         @JsonIgnore boolean playersKnew, @JsonIgnore boolean gmOnly,
                         @JsonIgnore List<Private> privately) {

    /**
     * What one player gets of an event privately, on their own queue ({@code /user/queue/handout}), besides what goes
     * on the topics: a handout is never sent on the players topic. With {@code themselves}, their user, it is for them
     * as a person rather than for their place in the campaign: only where they are signed in and run the campaign, not
     * where somebody else is signed in or a superadmin has switched to their place; null for all their connections.
     */
    public record Private(UUID participantId, BoardEvent event, @Nullable UUID themselves) {

        /** For all the participant's connections. */
        public Private(UUID participantId, BoardEvent event) {
            this(participantId, event, null);
        }
    }

    /** An event of the type about the map (null: campaign wide), settled, with nothing else set yet. */
    private static BoardEventBuilder of(EventType type, UUID mapId) {
        return builder().type(type).mapId(mapId).settled(true);
    }

    public static @NonNull BoardEvent tokenAdded(UUID mapId, TokenDto token) {
        return of(EventType.TOKEN_ADDED, mapId).token(token).build();
    }

    public static @NonNull BoardEvent tokenMoved(UUID mapId, TokenDto token, boolean settled) {
        return tokenMoved(mapId, token, settled, null);
    }

    /**
     * The token moved; a step of a player's drag under way says the waypoints it goes by too (null or empty: none), so
     * the others see the way it takes.
     */
    public static @NonNull BoardEvent tokenMoved(UUID mapId, TokenDto token, boolean settled,
                                                 @Nullable List<BoardPoint> waypoints) {
        return of(EventType.TOKEN_MOVED, mapId).settled(settled).token(token)
                .waypoints(waypoints == null || waypoints.isEmpty() ? null : waypoints).build();
    }

    /**
     * The token was put down; {@code playersKnew} whether the players could see it where it was, so they lose it when
     * they cannot see it where it is now.
     */
    public static @NonNull BoardEvent tokenPutDown(UUID mapId, TokenDto token, boolean playersKnew) {
        return of(EventType.TOKEN_MOVED, mapId).token(token).playersKnew(playersKnew).build();
    }

    /** The token took stairs: put down where it arrived, as {@link #tokenPutDown}. */
    public static @NonNull BoardEvent stairsTaken(UUID mapId, TokenDto token, StairsTakenDto stairs,
                                                  boolean playersKnew) {
        return of(EventType.TOKEN_MOVED, mapId).token(token).stairs(stairs).playersKnew(playersKnew).build();
    }

    /**
     * The token changed in something that does not decide whether the players see it (not its place, its size, the
     * grid's shape or whether it is revealed): of one they do not see they hear nothing.
     */
    public static BoardEvent tokenUpdated(UUID mapId, TokenDto token) {
        return tokenUpdated(mapId, token, false);
    }

    /**
     * The token changed; {@code playersKnew} whether the players could see it before, so of one they never knew that
     * they still cannot see they hear nothing, not even that it changed.
     */
    public static @NonNull BoardEvent tokenUpdated(UUID mapId, TokenDto token, boolean playersKnew) {
        return of(EventType.TOKEN_UPDATED, mapId).token(token).playersKnew(playersKnew).build();
    }

    /** The token changed in a way that shows only to the GMs: the players get nothing of it. */
    public static @NonNull BoardEvent tokenUpdatedForGms(UUID mapId, TokenDto token) {
        return of(EventType.TOKEN_UPDATED, mapId).token(token).gmOnly(true).build();
    }

    /** The token is gone for whoever gets this. */
    public static @NonNull BoardEvent tokenRemoved(UUID mapId, UUID tokenId) {
        return tokenRemoved(mapId, tokenId, false);
    }

    /** The token was deleted; {@code playersKnew} whether the players could see it: of another they hear nothing. */
    public static @NonNull BoardEvent tokenRemoved(UUID mapId, UUID tokenId, boolean playersKnew) {
        return of(EventType.TOKEN_REMOVED, mapId).tokenId(tokenId).playersKnew(playersKnew).build();
    }

    /** The same event, about something the players knew of before it (see {@code playersKnew}). */
    public @NonNull BoardEvent knownToPlayers() {
        return toBuilder().playersKnew(true).build();
    }

    public static @NonNull BoardEvent strokeAdded(UUID mapId, StrokeDto stroke) {
        return of(EventType.STROKE_ADDED, mapId).stroke(stroke).build();
    }

    /** The drawing changed; {@code playersKnew} whether the players could see it before. */
    public static @NonNull BoardEvent strokeUpdated(UUID mapId, StrokeDto stroke, boolean playersKnew) {
        return of(EventType.STROKE_UPDATED, mapId).stroke(stroke).playersKnew(playersKnew).build();
    }

    /** The drawing is gone for whoever gets this. */
    public static @NonNull BoardEvent strokeErased(UUID mapId, UUID strokeId) {
        return strokeErased(mapId, strokeId, false);
    }

    /** The drawing was deleted; {@code playersKnew} whether the players could see it: of another they hear nothing. */
    public static @NonNull BoardEvent strokeErased(UUID mapId, UUID strokeId, boolean playersKnew) {
        return of(EventType.STROKE_ERASED, mapId).strokeId(strokeId).playersKnew(playersKnew).build();
    }

    /**
     * The drawing {@code strokeId} was erased in part: {@code left}, what is left of it (may be none), replaces it.
     * {@code playersKnew} is whether the players could see it.
     */
    public static @NonNull BoardEvent strokeSplit(UUID mapId, UUID strokeId, List<StrokeDto> left,
                                                  boolean playersKnew) {
        return of(EventType.STROKE_SPLIT, mapId).strokeId(strokeId).strokes(left).playersKnew(playersKnew).build();
    }

    /** Every drawing on the map is gone; {@code playersKnew} of any of them. */
    public static @NonNull BoardEvent strokesCleared(UUID mapId, boolean playersKnew) {
        return of(EventType.STROKES_CLEARED, mapId).playersKnew(playersKnew).build();
    }

    public static @NonNull BoardEvent playerStrokesCleared(UUID mapId) {
        return of(EventType.PLAYER_STROKES_CLEARED, mapId).build();
    }

    public static @NonNull BoardEvent wallAdded(UUID mapId, WallDto wall) {
        return of(EventType.WALL_ADDED, mapId).wall(wall).build();
    }

    public static @NonNull BoardEvent wallUpdated(UUID mapId, WallDto wall) {
        return of(EventType.WALL_UPDATED, mapId).wall(wall).build();
    }

    /** The wall changed; {@code playersKnew} whether the players knew it before, so they lose it if they no longer do. */
    public static @NonNull BoardEvent wallUpdated(UUID mapId, WallDto wall, boolean playersKnew) {
        return of(EventType.WALL_UPDATED, mapId).wall(wall).playersKnew(playersKnew).build();
    }

    /** The wall is gone for whoever gets this. */
    public static @NonNull BoardEvent wallRemoved(UUID mapId, UUID wallId) {
        return wallRemoved(mapId, wallId, false);
    }

    /** The wall was deleted; {@code playersKnew} whether the players knew it: of another they hear nothing. */
    public static @NonNull BoardEvent wallRemoved(UUID mapId, UUID wallId, boolean playersKnew) {
        return of(EventType.WALL_REMOVED, mapId).wallId(wallId).playersKnew(playersKnew).build();
    }

    public static @NonNull BoardEvent noteAdded(UUID mapId, NoteDto note) {
        return of(EventType.NOTE_ADDED, mapId).note(note).build();
    }

    public static @NonNull BoardEvent noteMoved(UUID mapId, NoteDto note, boolean settled) {
        return of(EventType.NOTE_MOVED, mapId).settled(settled).note(note).build();
    }

    /** The note as whoever gets this has it now. */
    public static @NonNull BoardEvent noteUpdated(UUID mapId, NoteDto note) {
        return noteUpdated(mapId, note, false);
    }

    /** The note changed; {@code playersKnew} whether it was revealed before, so the players lose one now hidden. */
    public static @NonNull BoardEvent noteUpdated(UUID mapId, NoteDto note, boolean playersKnew) {
        return of(EventType.NOTE_UPDATED, mapId).note(note).playersKnew(playersKnew).build();
    }

    /** The note is gone for whoever gets this. */
    public static @NonNull BoardEvent noteRemoved(UUID mapId, UUID noteId) {
        return noteRemoved(mapId, noteId, false);
    }

    /** The note was deleted; {@code playersKnew} whether it was revealed: of another the players hear nothing. */
    public static @NonNull BoardEvent noteRemoved(UUID mapId, UUID noteId, boolean playersKnew) {
        return of(EventType.NOTE_REMOVED, mapId).noteId(noteId).playersKnew(playersKnew).build();
    }

    /** A handout made or changed; {@code privately} what each player it concerns gets instead. */
    public static @NonNull BoardEvent handoutUpdated(HandoutDto handout, List<Private> privately) {
        return of(EventType.HANDOUT_UPDATED, null).handout(handout).privately(privately).build();
    }

    /** A handout opened on the players' screens; {@code privately} what each player it concerns gets instead. */
    public static @NonNull BoardEvent handoutOpened(HandoutDto handout, List<Private> privately) {
        return of(EventType.HANDOUT_OPENED, null).handout(handout).privately(privately).build();
    }

    /** GM: the campaign's Discord channel changed; the GM's client asks for it again. */
    public static @NonNull BoardEvent discordChanged() {
        return of(EventType.DISCORD_CHANGED, null).build();
    }

    /** The campaign's planned sessions changed (or who can't make one); everybody's client asks for them again. */
    public static @NonNull BoardEvent scheduleChanged() {
        return of(EventType.SCHEDULE_CHANGED, null).build();
    }

    /** GM: what was done in the campaign since then is not saved yet; null once it is. */
    public static @NonNull BoardEvent savingChanged(@Nullable Instant unsavedSince) {
        return of(EventType.SAVING_CHANGED, null).unsavedSince(unsavedSince).build();
    }

    /** Rolls or fights of the campaign's logs were deleted or put back; everybody's client asks for them again. */
    public static @NonNull BoardEvent logsChanged() {
        return of(EventType.LOGS_CHANGED, null).build();
    }

    /** A clock made or changed; {@code playersKnew} whether it was shown before, so players lose one now hidden. */
    public static @NonNull BoardEvent clockUpdated(ClockDto clock, boolean playersKnew) {
        return of(EventType.CLOCK_UPDATED, null).clock(clock).playersKnew(playersKnew).build();
    }

    /** A clock deleted; {@code playersKnew} whether it was shown, so the players lose it too. */
    public static @NonNull BoardEvent clockRemoved(UUID clockId, boolean playersKnew) {
        return of(EventType.CLOCK_REMOVED, null).clockId(clockId).playersKnew(playersKnew).build();
    }

    /** Lights tokens carried burnt out, on any of the campaign's maps, as the in-game time moved on. */
    public static @NonNull BoardEvent lightsOut(List<LightOutDto> out) {
        return of(EventType.LIGHTS_OUT, null).lightsOut(List.copyOf(out)).build();
    }

    /** A handout deleted, or no longer one the player may read; {@code privately} for the players who could. */
    public static @NonNull BoardEvent handoutRemoved(UUID handoutId, List<Private> privately) {
        return of(EventType.HANDOUT_REMOVED, null).handoutId(handoutId).privately(privately).build();
    }

    public static @NonNull BoardEvent objectAdded(UUID mapId, MapObjectDto object) {
        return of(EventType.OBJECT_ADDED, mapId).object(object).build();
    }

    /** The object was added; its stairs lost {@code takenTags} (empty: none), which two others on the map have. */
    public static @NonNull BoardEvent objectAdded(UUID mapId, MapObjectDto object, List<String> takenTags) {
        return of(EventType.OBJECT_ADDED, mapId).object(object).takenTags(takenTags.isEmpty() ? null : takenTags)
                .build();
    }

    public static @NonNull BoardEvent objectMoved(UUID mapId, MapObjectDto object, boolean settled) {
        return of(EventType.OBJECT_MOVED, mapId).settled(settled).object(object).build();
    }

    /**
     * The object was put down; {@code playersKnew} whether the players could see it where it was, so they lose it when
     * they cannot see it where it is now.
     */
    public static @NonNull BoardEvent objectPutDown(UUID mapId, MapObjectDto object, boolean playersKnew) {
        return of(EventType.OBJECT_MOVED, mapId).object(object).playersKnew(playersKnew).build();
    }

    /** The object changed; {@code playersKnew} whether the players could see it before. */
    public static @NonNull BoardEvent objectUpdated(UUID mapId, MapObjectDto object, boolean playersKnew) {
        return of(EventType.OBJECT_UPDATED, mapId).object(object).playersKnew(playersKnew).build();
    }

    /** The object is gone for whoever gets this. */
    public static @NonNull BoardEvent objectRemoved(UUID mapId, UUID objectId) {
        return objectRemoved(mapId, objectId, false);
    }

    /** The object was deleted; {@code playersKnew} whether the players could see it: of another they hear nothing. */
    public static @NonNull BoardEvent objectRemoved(UUID mapId, UUID objectId, boolean playersKnew) {
        return of(EventType.OBJECT_REMOVED, mapId).objectId(objectId).playersKnew(playersKnew).build();
    }

    public static @NonNull BoardEvent floorAdded(UUID mapId, FloorDto floor) {
        return of(EventType.FLOOR_ADDED, mapId).floor(floor).build();
    }

    /** The floor changed; {@code playersKnew} whether the players could see it before. */
    public static @NonNull BoardEvent floorUpdated(UUID mapId, FloorDto floor, boolean playersKnew) {
        return of(EventType.FLOOR_UPDATED, mapId).floor(floor).playersKnew(playersKnew).build();
    }

    /** The floor is gone for whoever gets this. */
    public static @NonNull BoardEvent floorRemoved(UUID mapId, UUID floorId) {
        return floorRemoved(mapId, floorId, false);
    }

    /** The floor was deleted; {@code playersKnew} whether the players could see it: of another they hear nothing. */
    public static @NonNull BoardEvent floorRemoved(UUID mapId, UUID floorId, boolean playersKnew) {
        return of(EventType.FLOOR_REMOVED, mapId).floorId(floorId).playersKnew(playersKnew).build();
    }

    public static @NonNull BoardEvent glowsUpdated(UUID mapId, List<GlowDto> glows) {
        return of(EventType.GLOWS_UPDATED, mapId).glows(glows).build();
    }

    public static @NonNull BoardEvent fogUpdated(UUID mapId, FogUpdate update) {
        return of(EventType.FOG_UPDATED, mapId).fogUpdate(update).build();
    }

    /** Its content does not come with the event: whoever gets it loads the board again. */
    public static @NonNull BoardEvent mapImported(MapDto map) {
        return of(EventType.MAP_IMPORTED, map.id()).map(map).build();
    }

    public static @NonNull BoardEvent mapAdded(MapDto map) {
        return of(EventType.MAP_ADDED, map.id()).map(map).build();
    }

    /** A new travel map, hidden from the players as every new map. */
    public static @NonNull BoardEvent travelMapAdded(MapDto map, TravelDto travel) {
        return of(EventType.MAP_ADDED, map.id()).map(map).travel(travel).build();
    }

    /** Something changed on a travel map; {@code players} is what the players are told of it, null for nothing. */
    public static @NonNull BoardEvent travelChanged(UUID mapId, TravelChange change, @Nullable TravelChange players) {
        return of(EventType.TRAVEL_CHANGED, mapId).travelChange(change).playersTravelChange(players).build();
    }

    public static @NonNull BoardEvent mapUpdated(MapDto map) {
        return of(EventType.MAP_UPDATED, map.id()).map(map).build();
    }

    /** A revealed map the GM hid: it disappears for the players (see {@code playersKnew}). */
    public static @NonNull BoardEvent mapHidden(MapDto map) {
        return of(EventType.MAP_UPDATED, map.id()).map(map).playersKnew(true).build();
    }

    /** The map was deleted; {@code playersKnew} whether it was revealed, so the players lose it too. */
    public static @NonNull BoardEvent mapRemoved(UUID mapId, boolean playersKnew) {
        return of(EventType.MAP_REMOVED, mapId).playersKnew(playersKnew).build();
    }

    /** The campaign got a new name. */
    public static @NonNull BoardEvent sessionRenamed(String sessionName) {
        return of(EventType.SESSION_RENAMED, null).sessionName(sessionName).build();
    }

    public static @NonNull BoardEvent settingsChanged(SessionSettings settings) {
        return of(EventType.SETTINGS_CHANGED, null).settings(settings).build();
    }

    /**
     * The in-game time moved, and nothing else of the settings changed. While the players may not see the time
     * ({@code settings.time().playersSee()}), they hear nothing: what they would get is what they have, and would tell
     * them that it moved.
     */
    public static @NonNull BoardEvent timeMoved(SessionSettings settings) {
        return of(EventType.SETTINGS_CHANGED, null).settings(settings).gmOnly(!settings.time().playersSee()).build();
    }

    public static @NonNull BoardEvent participantJoined(ParticipantDto participant) {
        return of(EventType.PARTICIPANT_JOINED, null).participant(participant).build();
    }

    /** A participant's browser started (or resumed) pinging; carries the participant (its id is what matters). */
    public static @NonNull BoardEvent participantConnected(ParticipantDto participant) {
        return of(EventType.PARTICIPANT_CONNECTED, null).participant(participant).build();
    }

    /** A participant's browser stopped pinging long enough to be considered gone. */
    public static @NonNull BoardEvent participantDisconnected(ParticipantDto participant) {
        return of(EventType.PARTICIPANT_DISCONNECTED, null).participant(participant).build();
    }

    /** A participant changed: their name, role, or the account they are linked to. */
    public static @NonNull BoardEvent participantUpdated(ParticipantDto participant) {
        return of(EventType.PARTICIPANT_UPDATED, null).participant(participant).build();
    }

    /**
     * The campaign's owner offers it to a GM, or no longer does: what each of the two gets of it. Sent to nobody else,
     * the other GMs included.
     */
    public static @NonNull BoardEvent ownerOffer(List<Private> toTheTwo) {
        return of(EventType.OWNER_OFFER, null).privately(toTheTwo).build();
    }

    /** What the one with the place gets of the offer (null: there is none any more), signed in as themselves. */
    public static @NonNull Private ownerOfferTo(UUID participantId, UUID userId, @Nullable OwnerOffer offer) {
        return new Private(participantId, of(EventType.OWNER_OFFER, null).offer(offer).build(), userId);
    }

    /** The game master removed a participant from the game for good, or they left it. */
    public static @NonNull BoardEvent participantRemoved(ParticipantDto participant) {
        return of(EventType.PARTICIPANT_REMOVED, null).participant(participant).build();
    }

    /** The participant, removed by the event before, left the campaign themselves; for the GMs. */
    public static @NonNull BoardEvent participantLeft(ParticipantDto participant) {
        return of(EventType.PARTICIPANT_LEFT, null).participant(participant).build();
    }

    /** Who said they are away, and whose hands are up, now. */
    public static @NonNull BoardEvent signalsChanged(TableSignalsDto signals) {
        return of(EventType.SIGNALS_CHANGED, null).signals(signals).build();
    }

    /** Somebody played the safety card, or played the one shown again; it says what they ask for, never who. */
    public static @NonNull BoardEvent safetyCard(SafetyCardDto card) {
        return of(EventType.SAFETY_CARD, null).safetyCard(card).build();
    }

    /** A GM got the safety card: it goes for every GM, and the players are told. */
    public static @NonNull BoardEvent safetyCardDone(SafetyCardDto card) {
        return of(EventType.SAFETY_CARD_DONE, null).safetyCard(card).build();
    }

    /** Asks the game master to share where they are looking (sent only on the GM topic). */
    public static @NonNull BoardEvent gmViewRequest() {
        return of(EventType.GM_VIEW_REQUEST, null).build();
    }

    /** The game master's current map and view, forwarded to the players who asked to follow. */
    public static @NonNull BoardEvent gmView(GmView view) {
        return of(EventType.GM_VIEW, view.mapId()).gmView(view).build();
    }

    /** Somebody points at a spot on a map; shown briefly and never stored. */
    public static @NonNull BoardEvent ping(UUID mapId, PingDto ping) {
        return of(EventType.PING, mapId).ping(ping).build();
    }

    /** Somebody measures with the ruler on a map, or takes a measure away; shown a while and never stored. */
    public static @NonNull BoardEvent measured(UUID mapId, MeasureDto measure) {
        return of(EventType.MEASURED, mapId).measure(measure).build();
    }

    /**
     * Somebody places an area template on a map, or one is taken away; it stays while its placer is on the board, and
     * is never stored.
     */
    public static @NonNull BoardEvent templatePlaced(UUID mapId, TemplateDto template) {
        return of(EventType.TEMPLATE_PLACED, mapId).template(template).build();
    }

    /** The fight on a map changed ({@code combat} is the fight) or is over (null). */
    public static @NonNull BoardEvent combatUpdated(UUID mapId, CombatDto combat) {
        return combatUpdated(mapId, combat, true);
    }

    /** As {@link #combatUpdated(UUID, CombatDto)}, {@code playersKnew} saying whether it went on before: it starts if not. */
    public static @NonNull BoardEvent combatUpdated(UUID mapId, CombatDto combat, boolean playersKnew) {
        return of(EventType.COMBAT_UPDATED, mapId).combat(combat).playersKnew(playersKnew).build();
    }

    /** Lines added to the log of the fight on the map. */
    public static @NonNull BoardEvent combatLogged(UUID mapId, List<CombatLogLine> lines) {
        return of(EventType.COMBAT_LOGGED, mapId).combatLog(List.copyOf(lines)).build();
    }

    /** States that ran out on tokens of the map. */
    public static @NonNull BoardEvent statesEnded(UUID mapId, List<StateEndedDto> ended) {
        return of(EventType.STATES_ENDED, mapId).statesEnded(List.copyOf(ended)).build();
    }

    /** A roll of the dice, for the whole campaign. */
    public static @NonNull BoardEvent rolled(RollDto roll) {
        return of(EventType.ROLLED, null).roll(roll).build();
    }

    /** The campaign's hit point settings were saved. */
    public static @NonNull BoardEvent hitPointsChanged(HitPointsDto hitPoints) {
        return of(EventType.HIT_POINTS_CHANGED, null).hitPoints(hitPoints).build();
    }

    /** The campaign's list of PC/NPC states was saved. */
    public static @NonNull BoardEvent statesChanged(List<CampaignStateDto> states) {
        return of(EventType.STATES_CHANGED, null).states(states).build();
    }

    /** The campaign's list of stats, and how modified stats are shown, was saved. */
    public static @NonNull BoardEvent statsChanged(List<CampaignStatDto> stats, StatModifierStyle statModifierStyle,
                                                   List<DerivedValue> derivedValues, List<UUID> tablesProjectIds,
                                                   List<SheetField> fields) {
        return of(EventType.STATS_CHANGED, null)
                .stats(stats)
                .statModifierStyle(statModifierStyle)
                .derivedValues(derivedValues)
                .tablesProjectIds(tablesProjectIds)
                .fields(fields)
                .build();
    }

    /** The campaign's resources and rests were saved. */
    public static @NonNull BoardEvent resourcesChanged(List<Resource> resources, List<Rest> rests) {
        return of(EventType.RESOURCES_CHANGED, null).resources(resources).rests(rests).build();
    }

    /** The campaign's list of skills was saved. */
    public static @NonNull BoardEvent skillsChanged(List<CampaignSkillDto> skills, boolean trackExperience) {
        return of(EventType.SKILLS_CHANGED, null).skills(skills).trackExperience(trackExperience).build();
    }

    /** The campaign's library of gear was saved. */
    public static @NonNull BoardEvent gearChanged(List<GearDto> gear) {
        return of(EventType.GEAR_CHANGED, null).gear(gear).build();
    }

    /**
     * How the campaign's sheets are laid out was saved: the full sheet (null: the default layout) and the Sheet panel
     * (null: it shows the full sheet's).
     */
    public static @NonNull BoardEvent sheetLayoutChanged(SheetLayoutNode layout, SheetLayoutNode panelLayout) {
        return of(EventType.SHEET_LAYOUT_CHANGED, null).sheetLayout(layout).sheetPanelLayout(panelLayout).build();
    }

    /** A character's sheet was uploaded or its current HP changed. */
    public static @NonNull BoardEvent sheetChanged(CharacterSheetDto sheet) {
        return of(EventType.SHEET_CHANGED, null).sheet(sheet).build();
    }
}
