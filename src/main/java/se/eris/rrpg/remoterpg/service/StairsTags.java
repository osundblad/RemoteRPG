package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Stairs;
import se.eris.rrpg.remoterpg.domain.StairsWay;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/**
 * The tags that join stairs on a map (see {@link Stairs}): a tag joins two objects, never three. Typed on a third it is
 * refused, and an object that comes to the map with it (pasted, imported, put back) comes without it, so that nothing
 * added breaks stairs in use.
 */
@Component
public class StairsTags {

    private final MapObjectRepository objects;
    private final FogService fog;

    public StairsTags(MapObjectRepository objects, FogService fog) {
        this.objects = objects;
        this.fog = fog;
    }

    /** Stairs that may stand on a map, and the tags they lost to do so. */
    record Fitting(Stairs stairs, List<String> takenTags) {
    }

    /**
     * The stairs with their tags cleaned as names are (a way with an empty tag is none); refused when a tag is too long,
     * or both ways have the same.
     */
    static @NonNull Stairs checked(@Nullable Stairs stairs) {
        if (stairs == null) {
            return Stairs.NONE;
        }
        Stairs cleaned = new Stairs(checked(stairs.up()), checked(stairs.down()));
        if (cleaned.up() != null && cleaned.down() != null && cleaned.keys().size() == 1) {
            throw Errors.badRequest("The way up and the way down need different tags");
        }
        return cleaned;
    }

    private static Stairs.@Nullable Way checked(Stairs.@Nullable Way way) {
        String tag = way == null ? "" : VisibleText.cleaned(way.tag());
        if (tag.length() > Stairs.MAX_TAG_LENGTH) {
            throw Errors.badRequest("A stairs tag is at most " + Stairs.MAX_TAG_LENGTH + " characters");
        }
        if (tag.isEmpty()) {
            return null;
        }
        if (way.x() == null && way.y() == null) {
            return new Stairs.Way(tag);
        }
        return new Stairs.Way(tag, partOf(way.x()), partOf(way.y()));
    }

    /** Where on an object a way is, along one side of it from its middle, to a ten thousandth. */
    private static double partOf(@Nullable Double part) {
        if (part == null || !(Math.abs(part) <= 0.5)) { // nor NaN
            throw Errors.badRequest("A way of stairs is on the object, from -0.5 to 0.5 of its width and height");
        }
        return Math.round(part * 1e4) / 1e4;
    }

    /** Refuses stairs for the object {@code selfId} with a tag that two other objects of the map have already. */
    void requireFree(UUID mapId, UUID selfId, Stairs stairs) {
        for (StairsWay way : StairsWay.values()) {
            Stairs.Way wanted = stairs.way(way);
            List<MapObject> joined = wanted == null ? List.of() : withTag(mapId, selfId, wanted.tag());
            if (joined.size() >= 2) {
                throw Errors.conflict("Tag " + wanted.tag() + " already joins " + joined.get(0).getName() + " and "
                        + joined.get(1).getName() + ". Use another tag.");
            }
        }
    }

    /** The stairs of an object about to come to the map, without the tags two objects there have already. */
    @NonNull Fitting fitting(UUID mapId, UUID selfId, Stairs stairs) {
        Stairs left = stairs;
        List<String> taken = new ArrayList<>();
        for (StairsWay way : StairsWay.values()) {
            Stairs.Way wanted = stairs.way(way);
            if (wanted != null && withTag(mapId, selfId, wanted.tag()).size() >= 2) {
                left = left.with(way, null);
                taken.add(wanted.tag());
            }
        }
        return new Fitting(left, taken);
    }

    /** The other end of a way: the object, and which of its own ways has the tag. */
    record End(MapObject object, StairsWay way) {
    }

    /** The other end of the way {@code way} of the object's stairs; null when it has none, or no match on the map. */
    @Nullable End otherEnd(MapObject object, StairsWay way) {
        Stairs.Way mine = object.getStairs().way(way);
        if (mine == null) {
            return null;
        }
        List<MapObject> others = withTag(object.getMapId(), object.getId(), mine.tag());
        if (others.size() != 1) {
            return null;
        }
        Stairs.Way up = others.getFirst().getStairs().up();
        return new End(others.getFirst(), up != null && Stairs.key(up.tag()).equals(Stairs.key(mine.tag()))
                ? StairsWay.UP : StairsWay.DOWN);
    }

    /** The objects of the map but {@code selfId} with a way of this tag. */
    @NonNull List<MapObject> withTag(UUID mapId, @Nullable UUID selfId, @Nullable String tag) {
        String key = Stairs.key(tag);
        return objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId).stream()
                .filter(o -> !o.getId().equals(selfId) && o.getStairs().keys().contains(key)).toList();
    }

    /**
     * The updates of the other objects of the map whose stairs may have begun or ceased to work, now that the object
     * {@code selfId} has {@code after} for stairs in place of {@code before}: the players are told which ways work.
     */
    @NonNull List<BoardEvent> othersChanged(UUID mapId, UUID selfId, Stairs before, Stairs after) {
        Set<String> changed = new HashSet<>(before.keys());
        changed.addAll(after.keys());
        Set<String> kept = new HashSet<>(before.keys());
        kept.retainAll(after.keys());
        changed.removeAll(kept);
        if (changed.isEmpty()) {
            return List.of();
        }
        return objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId).stream()
                .filter(o -> !Objects.equals(o.getId(), selfId)
                        && o.getStairs().keys().stream().anyMatch(changed::contains))
                .map(MapObjectDto::from)
                .map(o -> BoardEvent.objectUpdated(mapId, o, fog.context(mapId).objectVisible(o)))
                .toList();
    }
}
