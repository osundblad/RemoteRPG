package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.TravelMap;
import se.eris.rrpg.remoterpg.domain.PlacementArea;
import se.eris.rrpg.remoterpg.domain.SquareScale;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AreaDto;
import se.eris.rrpg.remoterpg.dto.BackgroundColorCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.DefaultVisionCommand;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.GridColorCommand;
import se.eris.rrpg.remoterpg.dto.GridCommand;
import se.eris.rrpg.remoterpg.dto.GridOpacityCommand;
import se.eris.rrpg.remoterpg.dto.HatchingColorCommand;
import se.eris.rrpg.remoterpg.dto.HatchingCommand;
import se.eris.rrpg.remoterpg.dto.ImageOffsetCommand;
import se.eris.rrpg.remoterpg.dto.ImageScaleCommand;
import se.eris.rrpg.remoterpg.dto.LightSettings;
import se.eris.rrpg.remoterpg.dto.MapDto;
import se.eris.rrpg.remoterpg.dto.MapScaleCommand;
import se.eris.rrpg.remoterpg.dto.MapTokenSnapCommand;
import se.eris.rrpg.remoterpg.dto.MapWallsStopCommand;
import se.eris.rrpg.remoterpg.dto.PlacementAreasCommand;
import se.eris.rrpg.remoterpg.dto.RenameMapCommand;
import se.eris.rrpg.remoterpg.dto.ReorderMapsCommand;
import se.eris.rrpg.remoterpg.dto.ResizeMapCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * The maps of a campaign. Only the game master manages them. New maps start hidden: the GM prepares a map and
 * reveals it to the players when the party gets there.
 */
@Service
@Transactional
public class MapService {

    static final int MAX_WORLD_SIZE = 20_000;
    static final int MAX_SQUARES = 200;
    static final int MAX_MAPS = 20;
    static final int MAX_NAME_LENGTH = 50;
    static final double MIN_GRID_OPACITY = 0.05;
    static final int MAX_IMAGE_OFFSET = MAX_WORLD_SIZE;
    static final double MIN_IMAGE_SCALE = 0.1;
    static final double MAX_IMAGE_SCALE = 4.0;
    /** How far past a square's edge a picture's edge may reach and still be taken as on it, in pixels. */
    static final double FIT_TOLERANCE = 2;

    private final GameMapRepository maps;
    private final BoardAccess access;
    private final FogService fog;
    private final CharacterSheets sheets;
    private final LightChanges lights;
    private final LightService light;
    /** Where tokens on walls came from, forgotten with their map. */
    private final TokenApproaches approaches;
    private final PlayState state;
    /** The pictures replaced or removed lately, for the GM to put back. */
    private final UndoStash undo;
    private final StoredImageRepository images;
    private final ImageDimensions dimensions;
    /** The in-game time, some of which may wait for a map to be shown. */
    private final TimeKeeper time;
    /** What is kept of the fight on a map, forgotten with it. */
    private final CombatTracker combats;
    private final TravelSuggestions suggestions;
    private final SitesHiddenByMoves hiddenByMoves;
    /** What is on the travel maps. */
    private final TravelMaps travelMaps;
    /** Whose the PCs in the parties of the travel maps are. */
    private final PartyPlayers partyPlayers;
    /** What is taken now, on top of the most the code takes. */
    private final Limits limits;

    public MapService(GameMapRepository maps, BoardAccess access, FogService fog, CharacterSheets sheets,
                      LightChanges lights, LightService light, PlayState state, UndoStash undo,
                      StoredImageRepository images, ImageDimensions dimensions, TokenApproaches approaches,
                      TimeKeeper time, CombatTracker combats, TravelMaps travelMaps, TravelSuggestions suggestions,
                      SitesHiddenByMoves hiddenByMoves, PartyPlayers partyPlayers, Limits limits) {
        this.partyPlayers = partyPlayers;
        this.limits = limits;
        this.suggestions = suggestions;
        this.hiddenByMoves = hiddenByMoves;
        this.travelMaps = travelMaps;
        this.combats = combats;
        this.time = time;
        this.approaches = approaches;
        this.undo = undo;
        this.images = images;
        this.dimensions = dimensions;
        this.lights = lights;
        this.light = light;
        this.state = state;
        this.sheets = sheets;
        this.maps = maps;
        this.access = access;
        this.fog = fog;
    }

    public BoardEvent addMap(ParticipantPrincipal actor, UUID sessionId, @Nullable AddMapCommand cmd) {
        Authorization.requireGm(actor, sessionId);
        List<GameMap> all = maps.findBySessionIdOrderBySortOrder(sessionId);
        requireRoomForMap(all.size());
        int sortOrder = nextSortOrder(all);
        String name = cmd == null || cmd.name() == null || cmd.name().isBlank()
                ? "Map " + (all.size() + 1)
                : validName(cmd.name());
        limits.requireLength(Limit.MAP_NAME_LENGTH, "Map name", name, null);
        GameMap map = new GameMap(sessionId, name, sortOrder, false);
        if (cmd == null || cmd.travel() == null) {
            return BoardEvent.mapAdded(MapDto.from(maps.save(map)));
        }
        TravelMap land = travelMaps.blank(map, cmd.travel());
        maps.save(map);
        travelMaps.add(land);
        return BoardEvent.travelMapAdded(MapDto.from(map), travelMaps.dto(map, true));
    }

    /**
     * Where a new map goes among the campaign's maps {@code all}: after the last. Refused when the campaign has as many
     * maps as it can have.
     */
    static int nextSortOrder(List<GameMap> all) {
        if (all.size() >= MAX_MAPS) {
            throw tooManyMaps();
        }
        return all.stream().mapToInt(GameMap::getSortOrder).max().orElse(-1) + 1;
    }

    private void requireRoomForMap(int present) {
        limits.requireRoom(Limit.MAPS_PER_CAMPAIGN, present, 1);
    }

    /** The error for a campaign with more maps than it can have. */
    static RuntimeException tooManyMaps() {
        return Errors.badRequest("A campaign can have at most " + MAX_MAPS + " maps");
    }

    /**
     * Puts the map tabs in a new order. The command lists every map, the leftmost first; an update goes out for each
     * map whose place changed.
     */
    public List<BoardEvent> reorderMaps(ParticipantPrincipal actor, UUID sessionId, @Nullable ReorderMapsCommand cmd) {
        Authorization.requireGm(actor, sessionId);
        List<GameMap> leftFirst = OrderedLists.inListedOrder(cmd == null ? null : cmd.mapIds(),
                maps.findBySessionIdOrderBySortOrder(sessionId), GameMap::getId, "The map list is out of date");
        List<BoardEvent> events = new ArrayList<>();
        for (int i = 0; i < leftFirst.size(); i++) {
            GameMap map = leftFirst.get(i);
            if (map.getSortOrder() != i) {
                map.setSortOrder(i);
                events.add(BoardEvent.mapUpdated(MapDto.from(map)));
            }
        }
        return events;
    }

    public BoardEvent renameMap(ParticipantPrincipal actor, UUID sessionId, UUID mapId, RenameMapCommand cmd) {
        GameMap map = access.gmAnyMap(actor, sessionId, mapId);
        String name = validName(cmd.name());
        limits.requireLength(Limit.MAP_NAME_LENGTH, "Map name", name, map.getName());
        map.setName(name);
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    /**
     * Shows the map to the players or hides it again. Hiding does not delete anything. The in-game time that waited for
     * the map to be shown passes then (see {@link TimeKeeper}); the map's own event comes first.
     */
    public List<BoardEvent> setRevealed(ParticipantPrincipal actor, UUID sessionId, UUID mapId, RevealMapCommand cmd) {
        GameMap map = access.gmAnyMap(actor, sessionId, mapId);
        boolean wasRevealed = map.isRevealed();
        map.setRevealed(cmd.revealed());
        List<BoardEvent> events = new ArrayList<>();
        events.add(wasRevealed && !cmd.revealed() ? BoardEvent.mapHidden(MapDto.from(map))
                : BoardEvent.mapUpdated(MapDto.from(map)));
        if (cmd.revealed()) {
            events.addAll(time.shown(map));
        }
        return events;
    }

    /** Shows or hides the square grid over the map, for everybody. */
    public BoardEvent setGridVisible(ParticipantPrincipal actor, UUID sessionId, UUID mapId, GridCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        map.setShowGrid(cmd.visible());
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    /**
     * GM only: draws the map with Dyson hatching in the rock outside its walls, or without, for everybody who sees it.
     * Each viewer's board draws it from what they know of the map.
     */
    public BoardEvent setHatching(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                  @Nullable HatchingCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        map.setHatching(cmd != null && cmd.on());
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    /** GM only: the color the map's hatching is drawn in, #rrggbb; none for the colors of the walls it lies along. */
    public BoardEvent setHatchingColor(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                       @Nullable HatchingColorCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        String color = cmd == null ? null : cmd.color();
        map.setHatchingColor(color == null ? null : BoardValidation.solidColor(color, "Hatching color"));
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    /** Scales the picture relative to the grid, so it can be lined up with it. The board itself does not change. */
    public BoardEvent setImageScale(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                    @Nullable ImageScaleCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        double scale = cmd == null ? Double.NaN : cmd.scale(); // none is refused as no scale at all
        requireImageScale(scale);
        map.setImageScale(Math.round(scale * 10000) / 10000.0); // 0.01% steps
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    /** Refuses a picture scale that is no number or outside {@link #MIN_IMAGE_SCALE} to {@link #MAX_IMAGE_SCALE}. */
    static void requireImageScale(double scale) {
        if (!Double.isFinite(scale) || scale < MIN_IMAGE_SCALE || scale > MAX_IMAGE_SCALE) {
            throw Errors.badRequest("The picture scale must be between " + Math.round(MIN_IMAGE_SCALE * 100) + "% and "
                    + Math.round(MAX_IMAGE_SCALE * 100) + "%");
        }
    }

    /** Moves the picture on the board, so it can be lined up with the grid. The board itself does not change. */
    public BoardEvent setImageOffset(ParticipantPrincipal actor, UUID sessionId, UUID mapId, ImageOffsetCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        if (cmd == null) {
            throw imageOffsetOutOfRange();
        }
        requireImageOffset(cmd.x(), cmd.y());
        map.setImageOffsetX(cmd.x());
        map.setImageOffsetY(cmd.y());
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    /** Refuses a picture moved more than {@link #MAX_IMAGE_OFFSET} pixels either way. */
    static void requireImageOffset(int x, int y) {
        if (!BoardValidation.within(x, MAX_IMAGE_OFFSET) || !BoardValidation.within(y, MAX_IMAGE_OFFSET)) {
            throw imageOffsetOutOfRange();
        }
    }

    private static RuntimeException imageOffsetOutOfRange() {
        return Errors.badRequest("The picture can be moved at most " + MAX_IMAGE_OFFSET + " pixels in each direction");
    }

    /** Sets how strongly the grid lines show, for everybody. */
    public BoardEvent setGridOpacity(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                     @Nullable GridOpacityCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        double opacity = cmd == null ? Double.NaN : cmd.opacity(); // none is refused as no opacity at all
        requireGridOpacity(opacity);
        map.setGridOpacity(BoardValidation.round(opacity));
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    /** Refuses a grid opacity that is no number or outside {@link #MIN_GRID_OPACITY} to 1. */
    static void requireGridOpacity(double opacity) {
        if (!Double.isFinite(opacity) || opacity < MIN_GRID_OPACITY || opacity > 1) {
            throw Errors.badRequest("The grid opacity must be between " + Math.round(MIN_GRID_OPACITY * 100)
                    + "% and 100%");
        }
    }

    /** Sets the color of the grid lines, for everybody. */
    public BoardEvent setGridColor(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                   @Nullable GridColorCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        map.setGridColor(BoardValidation.solidColor(cmd == null ? null : cmd.color(), "Color"));
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    /** Sets how long a square is on the map (null: as long as the campaign's), for everybody. */
    public BoardEvent setScale(ParticipantPrincipal actor, UUID sessionId, UUID mapId, @Nullable MapScaleCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        SquareScale scale = cmd == null ? null : cmd.scale();
        if (scale != null) {
            BoardValidation.requireScale(scale);
        }
        map.setScale(scale);
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    /**
     * Sets where tokens may be put down on the map, for everybody. Tokens already on it stay where they are; each lands
     * where the new placement lets it when next moved.
     */
    public BoardEvent setTokenSnap(ParticipantPrincipal actor, UUID sessionId, UUID mapId, MapTokenSnapCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        if (cmd == null || cmd.tokenSnap() == null) {
            throw Errors.badRequest("Token placement is required");
        }
        map.setTokenSnap(cmd.tokenSnap());
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    /**
     * Sets whether walls, closed doors and windows stop the tokens the players drag across them on the map, and whether
     * those tokens go round the walls; either may be left as it is. Tokens already beyond a wall stay where they are.
     */
    public BoardEvent setWallsStopTokens(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                         @Nullable MapWallsStopCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        if (cmd == null || cmd.wallsStopTokens() == null && cmd.wallsRouteTokens() == null) {
            throw Errors.badRequest("Whether walls stop tokens, or whether tokens go round them, is required");
        }
        if (cmd.wallsStopTokens() != null) {
            map.setWallsStopTokens(cmd.wallsStopTokens());
        }
        if (cmd.wallsRouteTokens() != null) {
            map.setWallsRouteTokens(cmd.wallsRouteTokens());
        }
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    /** Sets the color of the board where the background picture does not cover it, for everybody. */
    public BoardEvent setBackgroundColor(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                         @Nullable BackgroundColorCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        map.setBackgroundColor(BoardValidation.solidColor(cmd == null ? null : cmd.color(), "Color"));
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    public BoardEvent updateFogSettings(ParticipantPrincipal actor, UUID sessionId, UUID mapId, FogSettings cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        FogContext before = fog.lockedContext(mapId);
        boolean wasFog = map.isFogEnabled();
        boolean wasAuto = map.isAutoRecalculateFog();
        map.setFogEnabled(cmd.fogEnabled());
        map.setAutoRecalculateFog(cmd.autoRecalculateFog());
        if (cmd.exploreAlongWay() != null) {
            map.setExploreAlongWay(cmd.exploreAlongWay());
        }
        fog.onSettingsChanged(map, before, wasFog, wasAuto);
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    /** Sets whether the map is dark, and how it looks then, for everybody. */
    public BoardEvent setLight(ParticipantPrincipal actor, UUID sessionId, UUID mapId, LightSettings cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        if (cmd == null) {
            throw Errors.badRequest("Light settings are required");
        }
        map.setDark(cmd.dark());
        map.setAmbientLight(ambientLight(cmd.ambientLight()));
        map.setBakedLighting(cmd.bakedLighting());
        if (cmd.ambientSight() != null) {
            map.setAmbientSight(ambientSight(cmd.ambientSight()));
        }
        lights.changed(mapId);
        fog.autoRecalculate(mapId);
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    static int ambientSight(int percent) {
        if (percent < 0 || percent > 100) {
            throw Errors.badRequest("The light to see by must be between 0 and 100%");
        }
        return percent;
    }

    static String ambientLight(String color) {
        return BoardValidation.solidColor(color, "Ambient light");
    }

    /** Sets the vision PCs on the map get when it is activated. PCs that already see keep their own range. */
    public BoardEvent setDefaultVision(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                       DefaultVisionCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        if (cmd == null) {
            throw Errors.badRequest("Vision is required");
        }
        requireDefaultVision(cmd.visionRadius());
        map.setDefaultVisionRadius(cmd.visionRadius());
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    /**
     * Sets where the map puts new PCs, NPCs and objects. A null area goes back to the default one, worked out from the
     * board's size by the client.
     */
    public BoardEvent setPlacementAreas(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                       PlacementAreasCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        if (cmd == null) {
            throw Errors.badRequest("Placement areas are required");
        }
        map.setPcArea(placementArea(cmd.pcArea()));
        map.setNpcArea(placementArea(cmd.npcArea()));
        map.setObjectArea(placementArea(cmd.objectArea()));
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    /** The area as stored, after checking it: at least a square each way, at most a whole board, at a valid place. */
    static @Nullable PlacementArea placementArea(@Nullable AreaDto area) {
        if (area == null) {
            return null;
        }
        if (area.width() < SQUARE || area.height() < SQUARE || area.width() > MAX_WORLD_SIZE
                || area.height() > MAX_WORLD_SIZE) {
            throw Errors.badRequest("A placement area must be between one square and " + MAX_WORLD_SIZE
                    + " pixels each way");
        }
        BoardValidation.requireCoordinate(area.x());
        BoardValidation.requireCoordinate(area.y());
        return area.toArea();
    }

    static void requireDefaultVision(int visionRadius) {
        if (visionRadius < 1 || visionRadius > BoardValidation.MAX_VISION_RADIUS) {
            throw Errors.badRequest("Default vision must be between 1 and " + BoardValidation.MAX_VISION_RADIUS
                    + " squares");
        }
    }

    /** Sets the background image. {@code width} and {@code height} are the image's size, which is the board size. */
    public BoardEvent setImage(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UUID imageId, int width,
                               int height) {
        return setImage(actor, sessionId, mapId, imageId, width, height, null);
    }

    /**
     * Sets the background image, as {@link #setImage(ParticipantPrincipal, UUID, UUID, UUID, int, int)} does. With an
     * {@code undoId}, the picture before, its scale and offset, and the board and its fog as they were are kept under
     * it, for the GM to put back (see {@link UndoService#restore}).
     */
    public BoardEvent setImage(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UUID imageId, int width,
                               int height, @Nullable UUID undoId) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        state.aside(() -> access.requireImage(sessionId, imageId)); // the fog may wait for a thread
        requireWorldSize(width, height);
        FogContext before = fog.lockedContext(mapId);
        if (undoId != null) {
            undo.keepPicture(undoId, actor, sessionId, mapId, UndoStash.Picture.of(map,
                    UndoStash.Board.of(map, fog.kept(mapId),
                            new UndoStash.Left(imageId, width, height, fog.shownOnExploredLand(map)))));
        }
        map.becomePicture(imageId, 1.0, width, height); // a new picture starts at its natural size
        fog.onWorldSizeChanged(map, before);
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    /** Refuses a board less than 100 or more than {@link #MAX_WORLD_SIZE} pixels either way. */
    static void requireWorldSize(int width, int height) {
        if (width < 100 || height < 100 || width > MAX_WORLD_SIZE || height > MAX_WORLD_SIZE) {
            throw Errors.badRequest("Map size must be between 100 and " + MAX_WORLD_SIZE + " pixels");
        }
    }

    /** Removes the background image. The board keeps its size, so nothing on it moves. */
    public BoardEvent clearImage(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        return clearImage(actor, sessionId, mapId, null);
    }

    /**
     * Removes the background image, as {@link #clearImage(ParticipantPrincipal, UUID, UUID)} does. With an
     * {@code undoId}, the picture, its scale and offset are kept under it, for the GM to put back (see
     * {@link UndoService#restore}).
     */
    public BoardEvent clearImage(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UUID undoId) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        undo.keepPicture(undoId, actor, sessionId, mapId, UndoStash.Picture.of(map, null));
        map.setMapImageId(null);
        map.setImageScale(1.0);
        map.setImageOffsetX(0);
        map.setImageOffsetY(0);
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    /**
     * Grows or shrinks the board by whole squares on the chosen sides, independently of the background picture.
     * Changing the top or left side moves the board's corner, so tokens, walls, drawings and the picture stay where
     * they are, and so does what the PCs have explored on the part of the board that is kept.
     */
    public BoardEvent resizeMap(ParticipantPrincipal actor, UUID sessionId, UUID mapId, ResizeMapCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        if (cmd == null) {
            throw Errors.badRequest("Missing board size");
        }
        for (int side : new int[]{cmd.left(), cmd.right(), cmd.top(), cmd.bottom()}) {
            if (!BoardValidation.within(side, MAX_SQUARES)) {
                throw Errors.badRequest("A side can move at most " + MAX_SQUARES + " squares");
            }
        }
        long width = map.getWorldWidth() + ((long) cmd.left() + cmd.right()) * SQUARE;
        long height = map.getWorldHeight() + ((long) cmd.top() + cmd.bottom()) * SQUARE;
        // A board already larger (sized from a large picture) may still be made smaller.
        if (tooLarge(width, map.getWorldWidth()) || tooLarge(height, map.getWorldHeight())) {
            throw Errors.overLimit("The board can be at most " + limits.of(Limit.MAP_SQUARES)
                    + " squares wide and high");
        }
        long originX = map.getOriginX() - (long) cmd.left() * SQUARE;
        long originY = map.getOriginY() - (long) cmd.top() * SQUARE;
        return placeBoard(map, originX, originY, width, height);
    }

    /**
     * Fits the board to the map's picture as it is scaled and placed now, so all of it shows: the board's edges go to
     * the whole squares just outside the picture's, its corner too, so the picture and the grid it is lined up with
     * stay where they are. A picture's edge at most {@link #FIT_TOLERANCE} pixels past a square's is taken as on it, so
     * a lined-up picture gets no strip of board color. As for {@link #resizeMap}, nothing placed on the map moves, and
     * what the PCs explored on the part of the board that is kept stays explored.
     */
    public BoardEvent fitBoardToPicture(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        UUID imageId = map.getMapImageId();
        if (imageId == null) {
            throw Errors.badRequest("The map has no picture");
        }
        ImageDimensions.Dimensions size = state.aside(() -> images.findByIdAndSessionId(imageId, sessionId)
                        .map(image -> dimensions.of(List.of(image.getDataId())).get(image.getDataId())))
                .orElseThrow(() -> Errors.badRequest("The size of the map's picture cannot be read"));
        Squares across = fitted(map.getImageOffsetX(), size.width() * map.getImageScale());
        Squares down = fitted(map.getImageOffsetY(), size.height() * map.getImageScale());
        long width = across.count() * SQUARE;
        long height = down.count() * SQUARE;
        if (tooLarge(width, map.getWorldWidth()) || tooLarge(height, map.getWorldHeight())) {
            throw Errors.overLimit("The picture needs " + across.count() + " by " + down.count()
                    + " squares; a board can be at most " + limits.of(Limit.MAP_SQUARES) + " by "
                    + limits.of(Limit.MAP_SQUARES)
                    + ". Scale it down first.");
        }
        return placeBoard(map, across.first() * SQUARE, down.first() * SQUARE, width, height);
    }

    /** The whole squares along one side, the first of them and how many, that a picture's side covers. */
    record Squares(long first, long count) {
    }

    /**
     * The whole squares that cover a picture's side from {@code start}, {@code length} pixels long, rounded outward
     * except for at most {@link #FIT_TOLERANCE} pixels; at least one.
     */
    static Squares fitted(double start, double length) {
        long first = (long) Math.floor((start + FIT_TOLERANCE) / SQUARE);
        long end = (long) Math.ceil((start + length - FIT_TOLERANCE) / SQUARE);
        return new Squares(first, Math.max(1, end - first));
    }

    /**
     * Gives the board a new extent, {@code width} by {@code height} pixels from ({@code originX}, {@code originY}),
     * once it is at least one square and within where anything can be placed; the fog is moved onto it.
     */
    private BoardEvent placeBoard(GameMap map, long originX, long originY, long width, long height) {
        if (width < SQUARE || height < SQUARE) {
            throw Errors.badRequest("The board must be at least one square wide and high");
        }
        if (movesOffTheBoard(originX, width, map.getOriginX(), map.getWorldWidth())
                || movesOffTheBoard(originY, height, map.getOriginY(), map.getWorldHeight())) {
            throw Errors.badRequest("The board would reach past where anything can be placed");
        }
        // Moving one side out and the other in by as much keeps the size but moves the board.
        if (width == map.getWorldWidth() && height == map.getWorldHeight()
                && originX == map.getOriginX() && originY == map.getOriginY()) {
            return BoardEvent.mapUpdated(MapDto.from(map));
        }
        FogContext before = fog.lockedContext(map.getId());
        int oldOriginX = map.getOriginX();
        int oldOriginY = map.getOriginY();
        int oldWidth = map.getWorldWidth();
        int oldHeight = map.getWorldHeight();
        map.setOriginX((int) originX);
        map.setOriginY((int) originY);
        map.setWorldWidth((int) width);
        map.setWorldHeight((int) height);
        fog.onBoardResized(map, before, oldOriginX, oldOriginY, oldWidth, oldHeight);
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    /** Whether a side of {@code size} pixels is over the most squares, and larger than it was. */
    private boolean tooLarge(long size, int before) {
        return Math.round((double) size / SQUARE) > limits.of(Limit.MAP_SQUARES) && size > before;
    }

    /**
     * Whether a side from {@code start}, {@code size} long, reaches past where anything can be placed (±
     * {@link BoardValidation#MAX_COORDINATE}) further than it did: nothing could be placed there, and the campaign could
     * not be imported again.
     */
    private static boolean movesOffTheBoard(long start, long size, int startBefore, int sizeBefore) {
        long end = start + size;
        return (start < -BoardValidation.MAX_COORDINATE && start < startBefore)
                || (end > BoardValidation.MAX_COORDINATE && end > (long) startBefore + sizeBefore);
    }

    /** Deletes a map with everything on it. A campaign always keeps at least one map. */
    public BoardEvent removeMap(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        GameMap map = access.gmAnyMap(actor, sessionId, mapId);
        List<GameMap> all = maps.findBySessionIdOrderBySortOrder(sessionId);
        if (all.size() <= 1) {
            throw Errors.badRequest("A campaign needs at least one map");
        }
        boolean revealed = map.isRevealed();
        time.forgetMap(map);
        Runnable partyNews = partyPlayers.news(sessionId);
        maps.delete(map); // with its tokens, walls, objects, drawings, notes and fog
        sheets.deleteOrphans(sessionId);
        partyNews.run();
        // What the server keeps of it in memory goes once it is gone for good: when the deletion fails, it is kept.
        state.afterCommit(() -> {
            light.forget(List.of(mapId));
            approaches.forgetMaps(List.of(mapId));
            combats.forgetMaps(List.of(mapId));
            suggestions.forgetMaps(List.of(mapId));
            hiddenByMoves.forgetMaps(List.of(mapId));
        });
        return BoardEvent.mapRemoved(mapId, revealed);
    }

    /** The name stripped (of Unicode's white space too); 1-{@link #MAX_NAME_LENGTH} characters. */
    private static String validName(String name) {
        return BoardValidation.name(name, MAX_NAME_LENGTH, "Map name");
    }
}
