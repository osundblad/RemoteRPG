package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.Combat;
import se.eris.rrpg.remoterpg.domain.GameTime;
import se.eris.rrpg.remoterpg.domain.GearEffects;
import se.eris.rrpg.remoterpg.domain.HitRoll;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.MapRules;
import se.eris.rrpg.remoterpg.domain.ObjectAttributes;
import se.eris.rrpg.remoterpg.domain.RollRange;
import se.eris.rrpg.remoterpg.domain.SheetData;
import se.eris.rrpg.remoterpg.domain.WeaponStats;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode;
import tools.jackson.databind.JavaType;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;
import java.util.Objects;
import java.util.function.Predicate;

/**
 * A value kept in a text column as JSON. Null or blank text reads as the column's value for empty; a value for which
 * {@code writesNull} holds is written as null, and any other null value is written as the value for empty.
 *
 * @param <T> the type of the value
 */
public final class JsonColumn<T> {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    /** The campaign's rules; missing options get their defaults, and no rules are the defaults. */
    public static final JsonColumn<CampaignRules> RULES = withDefault(CampaignRules.class, CampaignRules.DEFAULT);

    /** A campaign's in-game time; missing values get their defaults, and none is the time not kept. */
    public static final JsonColumn<GameTime> GAME_TIME = withDefault(GameTime.class, GameTime.DEFAULT);

    /** A sheet layout; null stays null (the default layout, or the full sheet's). */
    public static final JsonColumn<SheetLayoutNode> LAYOUT = nullable(SheetLayoutNode.class);

    /** A sheet's data; null (as for sheets saved before it) is empty, and empty is null. */
    public static final JsonColumn<SheetData> SHEET_DATA = new JsonColumn<>(SheetData.class, SheetData.EMPTY,
            data -> data == null || data.holdsNothing());

    /** What a piece of gear changes; none is written as such, never as null. */
    public static final JsonColumn<GearEffects> GEAR_EFFECTS = withDefault(GearEffects.class, GearEffects.NONE);

    /** A weapon's values; null (not a weapon) stays null. */
    public static final JsonColumn<WeaponStats> WEAPON = nullable(WeaponStats.class);

    /** A light; null (no light) stays null. */
    public static final JsonColumn<Light> LIGHT = nullable(Light.class);

    /** What only some objects have; null (an ordinary object) is none, and none is null. */
    public static final JsonColumn<ObjectAttributes> OBJECT_ATTRIBUTES = new JsonColumn<>(ObjectAttributes.class,
            ObjectAttributes.NONE, attributes -> attributes == null || attributes.holdNothing());

    /** A map's options; missing options get their defaults, and no options are the defaults. */
    public static final JsonColumn<MapRules> MAP_RULES = withDefault(MapRules.class, MapRules.DEFAULT);
    /** A map's fight; null (no fight) stays null. */
    public static final JsonColumn<Combat> COMBAT = nullable(Combat.class);

    /** A hit location table's hit rolls; none is written as an empty list. */
    public static final JsonColumn<List<HitRoll>> HIT_ROLLS = listOf(HitRoll.class);
    /** A hit location's range of each hit roll of its table, null where a roll never hits it. */
    public static final JsonColumn<List<RollRange>> ROLL_RANGES = listOf(RollRange.class);

    private final JavaType type;
    private final T empty;
    private final Predicate<T> writesNull;

    /**
     * @param type       the type to read
     * @param empty      what null or blank text reads as, and what a null value is written as unless
     *                   {@code writesNull} holds for it
     * @param writesNull which values are written as null; it is given null too
     */
    public JsonColumn(Class<T> type, T empty, Predicate<T> writesNull) {
        this(JSON.getTypeFactory().constructType(type), empty, writesNull);
    }

    private JsonColumn(JavaType type, T empty, Predicate<T> writesNull) {
        this.type = type;
        this.empty = empty;
        this.writesNull = writesNull;
    }

    /** A column of a list of {@code element}s, never written as null: null and blank text read as an empty list. */
    public static <E> @NonNull JsonColumn<List<E>> listOf(Class<E> element) {
        return new JsonColumn<>(JSON.getTypeFactory().constructCollectionType(List.class, element), List.of(),
                _ -> false);
    }

    /** A column where null stays null both ways. */
    public static <T> @NonNull JsonColumn<T> nullable(Class<T> type) {
        return new JsonColumn<>(type, null, Objects::isNull);
    }

    /** A column that is never written as null: null and blank text read as {@code empty}, and null is written so. */
    public static <T> @NonNull JsonColumn<T> withDefault(Class<T> type, T empty) {
        return new JsonColumn<>(type, empty, _ -> false);
    }

    /** The text to keep for a value. */
    public @Nullable String write(@Nullable T value) {
        if (writesNull.test(value)) {
            return null;
        }
        return JSON.writeValueAsString(value == null ? empty : value);
    }

    /** The value kept as this text. */
    public T read(@Nullable String text) {
        if (text == null || text.isBlank()) {
            return empty;
        }
        return JSON.readValue(StoredJson.withoutNul(text), type);
    }

}
