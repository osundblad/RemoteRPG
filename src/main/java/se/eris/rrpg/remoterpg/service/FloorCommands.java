package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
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
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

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
    /** What was deleted lately, for its deleter to put back. */
    private final UndoStash undo;

    public FloorCommands(BoardAccess access, MapFloorRepository floors, StoredImageRepository images, UndoStash undo) {
        this.access = access;
        this.floors = floors;
        this.images = images;
        this.undo = undo;
    }

    /** GM only: lays a new floor on top of the others. */
    public BoardEvent addFloor(ParticipantPrincipal actor, UUID sessionId, UUID mapId, FloorCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        MapFloor floor = new MapFloor(sessionId, mapId, floors.maxStackOrder(mapId) + 1);
        if (cmd.id() != null) {
            if (floors.existsById(cmd.id())) {
                throw Errors.badRequest("A floor with that id exists");
            }
            floor.setId(cmd.id());
        }
        set(floor, sessionId, cmd);
        requireRoom(floors, mapId, List.of(floor), null);
        return BoardEvent.floorAdded(mapId, FloorDto.from(floors.save(floor)));
    }

    /** GM only: everything about a floor but its place in the stack. */
    public BoardEvent updateFloor(ParticipantPrincipal actor, UUID sessionId, UUID mapId, FloorCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        MapFloor floor = floor(cmd.id(), mapId);
        set(floor, sessionId, cmd);
        requireRoom(floors, mapId, List.of(), floor);
        return BoardEvent.floorUpdated(mapId, FloorDto.from(floors.save(floor)));
    }

    /**
     * GM only: restacks the map's floors. The command lists every floor, the top one first; an update goes out for each
     * floor whose place changed.
     */
    public List<BoardEvent> reorderFloors(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                          ReorderFloorsCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        Map<UUID, MapFloor> byId = floors.findByMapIdStacked(mapId).stream()
                .collect(Collectors.toMap(MapFloor::getId, f -> f));
        List<UUID> topFirst = cmd.floorIds() == null ? List.of() : cmd.floorIds();
        if (topFirst.size() != byId.size() || !byId.keySet().equals(new HashSet<>(topFirst))) {
            throw Errors.badRequest("The floor list is out of date");
        }
        List<BoardEvent> events = new ArrayList<>();
        for (int i = 0; i < topFirst.size(); i++) {
            MapFloor floor = byId.get(topFirst.get(i));
            int stackOrder = topFirst.size() - i;
            if (floor.getStackOrder() != stackOrder) {
                floor.setStackOrder(stackOrder);
                events.add(BoardEvent.floorUpdated(mapId, FloorDto.from(floors.save(floor))));
            }
        }
        return events;
    }

    /** GM only: deletes a floor, kept for the GM to put back (see {@link UndoService}). */
    public BoardEvent removeFloor(ParticipantPrincipal actor, UUID sessionId, UUID mapId, RemoveFloorCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        MapFloor floor = floor(cmd.floorId(), mapId);
        floors.delete(floor);
        undo.keep(cmd.undoId(), actor, sessionId, mapId, kept -> kept.floors.add(floor));
        return BoardEvent.floorRemoved(mapId, floor.getId());
    }

    /**
     * GM only: deletes one of the campaign's own floor textures (not one that comes with the app), when no floor on
     * any of its maps has it: a floor's picture is no foreign key, so deleting one in use would leave floors without
     * their look. Reading the floors takes the campaign's turn, so none is laid with it meanwhile. Floors deleted lately
     * that have it can then no longer be put back (see {@link UndoStash#forgetFloorsWith}), once the deletion is saved.
     */
    public void deleteTexture(ParticipantPrincipal actor, UUID sessionId, UUID imageId) {
        Authorization.requireGm(actor, sessionId);
        StoredImage image = images.findByIdAndSessionId(imageId, sessionId)
                .filter(i -> i.getType() == ImageType.FLOOR)
                .orElseThrow(() -> Errors.notFound("Texture not found"));
        if (image.getBuiltin() != null) {
            throw Errors.badRequest("The textures that come with the app cannot be deleted");
        }
        long used = floors.countByImageId(sessionId, imageId);
        if (used > 0) {
            throw Errors.conflict(used == 1
                    ? "Used by 1 floor: change or delete it first"
                    : "Used by " + used + " floors: change or delete them first");
        }
        images.delete(image);
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                if (status == STATUS_COMMITTED) {
                    undo.forgetFloorsWith(sessionId, imageId);
                }
            }
        });
    }

    private MapFloor floor(UUID id, UUID mapId) {
        if (id == null) {
            throw Errors.badRequest("Floor id is required");
        }
        return floors.findByIdAndMapId(id, mapId).orElseThrow(() -> Errors.notFound("Floor not found"));
    }

    private void set(MapFloor floor, UUID sessionId, FloorCommand cmd) {
        // A picture of another kind may be one players may not get, as that of a map they have not been shown.
        if (cmd.imageId() == null || !images.existsByIdAndSessionIdAndFloorTrue(cmd.imageId(), sessionId)) {
            throw Errors.badRequest("A floor needs a texture of the campaign's");
        }
        FloorValues.set(floor, cmd.name(), cmd.points(), cmd.tileSquares(), cmd.rotation(), cmd.offsetX(),
                cmd.offsetY(), cmd.softEdge(), cmd.opacity());
        floor.setImageId(cmd.imageId());
    }

    /** Refuses floors {@code more} on the map, or {@code changed} as it now is, past the limits of a map's floors. */
    static void requireRoom(MapFloorRepository floors, UUID mapId, List<MapFloor> more, MapFloor changed) {
        List<MapFloor> present = floors.findByMapIdStacked(mapId);
        if (present.size() + more.size() > FloorValues.MAX_FLOORS_PER_MAP && !more.isEmpty()) {
            throw Errors.badRequest("Too many floors");
        }
        long corners = present.stream().filter(f -> changed == null || !f.getId().equals(changed.getId()))
                .mapToLong(f -> FloorValues.corners(f.getPoints())).sum()
                + more.stream().mapToLong(f -> FloorValues.corners(f.getPoints())).sum()
                + (changed == null ? 0 : FloorValues.corners(changed.getPoints()));
        if (corners > FloorValues.MAX_CORNERS_PER_MAP) {
            throw Errors.badRequest("The map's floors have too many corners");
        }
    }
}
