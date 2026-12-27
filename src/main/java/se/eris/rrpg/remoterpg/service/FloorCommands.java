package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.MapFloor;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.FloorCommand;
import se.eris.rrpg.remoterpg.dto.FloorDto;
import se.eris.rrpg.remoterpg.dto.RemoveFloorCommand;
import se.eris.rrpg.remoterpg.dto.ReorderFloorsCommand;
import se.eris.rrpg.remoterpg.repository.MapFloorRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Laying floors on a map, and changing, restacking and deleting them: the GM's alone. Floors block nothing, so none of it
 * changes what anybody sees.
 */
@Service
@Transactional
public class FloorCommands {

    private final BoardAccess access;
    private final MapFloorRepository floors;
    private final StoredImageRepository images;
    private final ImageService imageService;
    /** What was deleted lately, for its deleter to put back. */
    private final UndoStash undo;
    private final MapRoom room;
    /** What the players see of the floors. */
    private final FogService fog;
    /** What is taken now, on top of the most the code takes. */
    private final Limits limits;

    public FloorCommands(BoardAccess access, MapFloorRepository floors, StoredImageRepository images,
                         ImageService imageService, UndoStash undo, MapRoom room, FogService fog, Limits limits) {
        this.limits = limits;
        this.fog = fog;
        this.access = access;
        this.room = room;
        this.floors = floors;
        this.images = images;
        this.imageService = imageService;
        this.undo = undo;
    }

    /** GM only: lays a new floor on top of the others. */
    public BoardEvent addFloor(ParticipantPrincipal actor, UUID sessionId, UUID mapId, FloorCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        MapFloor floor = new MapFloor(sessionId, mapId, floors.maxStackOrder(mapId) + 1);
        BoardValidation.requireNewId(floors, undo, cmd.id(), "A floor with that id exists");
        if (cmd.id() != null) {
            floor.setId(cmd.id());
        }
        set(floor, sessionId, cmd);
        room.requireFloorRoom(mapId, List.of(floor), null);
        return BoardEvent.floorAdded(mapId, FloorDto.from(floors.save(floor)));
    }

    /** GM only: everything about a floor but its place in the stack. */
    public BoardEvent updateFloor(ParticipantPrincipal actor, UUID sessionId, UUID mapId, FloorCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        MapFloor floor = floor(cmd.id(), mapId);
        boolean playersKnew = playersSee(floor);
        set(floor, sessionId, cmd);
        room.requireFloorRoom(mapId, List.of(), floor);
        return BoardEvent.floorUpdated(mapId, FloorDto.from(floors.save(floor)), playersKnew);
    }

    /**
     * GM only: restacks the map's floors. The command lists every floor, the top one first; an update goes out for each
     * floor whose place changed.
     */
    public List<BoardEvent> reorderFloors(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                          ReorderFloorsCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        List<MapFloor> topFirst = OrderedLists.inListedOrder(cmd.floorIds(), floors.findByMapIdStacked(mapId),
                MapFloor::getId, "The floor list is out of date");
        List<BoardEvent> events = new ArrayList<>();
        for (int i = 0; i < topFirst.size(); i++) {
            MapFloor floor = topFirst.get(i);
            int stackOrder = topFirst.size() - i;
            if (floor.getStackOrder() != stackOrder) {
                floor.setStackOrder(stackOrder);
                // Its place in the stack does not decide whether they see it.
                events.add(BoardEvent.floorUpdated(mapId, FloorDto.from(floors.save(floor)), playersSee(floor)));
            }
        }
        return events;
    }

    /** Whether the players see the floor as it is now. */
    private boolean playersSee(MapFloor floor) {
        return fog.context(floor.getMapId()).floorVisible(FloorDto.from(floor));
    }

    /** GM only: deletes a floor, kept for the GM to put back (see {@link UndoService}). */
    public BoardEvent removeFloor(ParticipantPrincipal actor, UUID sessionId, UUID mapId, RemoveFloorCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        MapFloor floor = floor(cmd.floorId(), mapId);
        floors.delete(floor);
        undo.keep(cmd.undoId(), actor, sessionId, mapId, kept -> kept.floors.add(floor));
        return BoardEvent.floorRemoved(mapId, floor.getId(), playersSee(floor));
    }

    /**
     * GM only: deletes one of the campaign's own floor textures (not one that comes with the app), when no floor on
     * any of its maps has it, nor anything else of the campaign: a floor's picture is no foreign key, so deleting one in
     * use would leave floors without their look. Reading the floors takes the campaign's turn, so none is laid with it
     * meanwhile. Floors deleted lately that have it can then no longer be put back (see
     * {@link UndoStash#forgetImage}), once the deletion is saved; its bytes go unless another picture shows them (see
     * {@link ImageService#deleteUnused}).
     */
    public void deleteTexture(ParticipantPrincipal actor, UUID sessionId, UUID imageId) {
        Authorization.requireGm(actor, sessionId);
        StoredImage image = images.findByIdAndSessionId(imageId, sessionId)
                .filter(i -> i.getType() == ImageType.FLOOR)
                .orElseThrow(() -> Errors.notFound("Texture not found"));
        imageService.deleteUnused(image);
    }

    private MapFloor floor(UUID id, UUID mapId) {
        return BoardValidation.requireOnMap(floors, id, mapId, "Floor");
    }

    private void set(MapFloor floor, UUID sessionId, FloorCommand cmd) {
        // A picture of another kind may be one players may not get, as that of a map they have not been shown.
        if (cmd.imageId() == null || !images.existsByIdAndSessionIdAndFloorTrue(cmd.imageId(), sessionId)) {
            throw Errors.badRequest("A floor needs a texture of the campaign's");
        }
        String before = floor.getName();
        FloorValues.set(floor, cmd.name(), cmd.points(), cmd.tileSquares(), cmd.rotation(), cmd.offsetX(),
                cmd.offsetY(), cmd.softEdge(), cmd.opacity());
        limits.requireLength(Limit.FLOOR_NAME_LENGTH, "Floor name", floor.getName(), before);
        floor.setImageId(cmd.imageId());
    }
}
