package se.eris.rrpg.remoterpg.domain;

import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.Nullable;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

/**
 * A PC's or NPC's description, stats, skills and hit points, shared by the character's tokens on every map. Max HP
 * comes from the sheet file; current HP is kept here as the campaign goes on. Values of deleted stats and hit locations
 * go with them. HP at the locations of other tables than the sheet's are kept, unused, for when it uses that table
 * again.
 */
@Getter
@Setter
@NoArgsConstructor
public class CharacterSheet {

    private UUID characterId;

    private UUID sessionId;

    /** Null when the sheet has no Total HP. */
    private Integer totalHpMax;

    private Integer totalHpCurrent;

    /** Base armor points of Total HP, from 0 up; gear adds to it. */
    private int totalAp;

    /** The {@link HitLocationTable} the character's hit locations come from; null: the campaign's first. */
    private @Nullable UUID hitLocationTableId;

    /**
     * The sheet file (or edit) last put on the sheet, as JSON, so values the campaign had no stat or hit location for
     * then can be used when it gets them; null for none.
     */
    private @Nullable String source;

    private List<StatValue> stats = new ArrayList<>();

    /**
     * What needs no index or foreign key, as JSON in one column: the description, the skills, the gear and the
     * values of the campaign's attributes (see {@link SheetData}).
     */
    private SheetData data = SheetData.EMPTY;

    /** The skills in the sheet's order (kept in {@link #getData() data}); replaced as a whole when one changes. */
    public List<SkillValue> getSkills() {
        return data.skills();
    }

    public void setSkills(List<SkillValue> skills) {
        data = data.withSkills(skills);
    }

    /** The gear and weapons in the sheet's order (kept in {@link #getData() data}); replaced as a whole when one changes. */
    public List<SheetGear> getGear() {
        return data.gear();
    }

    public void setGear(List<SheetGear> gear) {
        data = data.withGear(gear);
    }

    /**
     * Markdown about the character, shown on all its tokens to everybody who sees one ("" for none; kept in
     * {@link #getData() data}).
     */
    public String getDescription() {
        return data.description();
    }

    public void setDescription(@Nullable String description) {
        data = data.withDescription(description == null ? "" : description);
    }

    /**
     * How much of the campaign's resources it has, by resource id (kept in {@link #getData() data}); replaced as a
     * whole when one changes.
     */
    public Map<UUID, ResourceValue> getResources() {
        return data.resources();
    }

    public void setResources(Map<UUID, ResourceValue> resources) {
        data = data.withResources(resources);
    }

    private List<LocationHp> locations = new ArrayList<>();

    /** What the gear that is on adds to the stat with this id. */
    public int gearStatChange(@Nullable UUID statId) {
        int change = 0;
        for (SheetGear g : getGear()) {
            if (g.active()) {
                for (GearEffects.StatChange c : g.effects().stats()) {
                    if (Objects.equals(statId, c.statId()) && c.change() != null) {
                        change += c.change();
                    }
                }
            }
        }
        return change;
    }

    /** What the gear that is on adds to the skill with this name, ignoring case. */
    public int gearSkillChange(String skill) {
        int change = 0;
        for (SheetGear g : getGear()) {
            if (g.active()) {
                for (GearEffects.SkillChange c : g.effects().skills()) {
                    if (c.name() != null && c.change() != null && c.name().equalsIgnoreCase(skill)) {
                        change += c.change();
                    }
                }
            }
        }
        return change;
    }

    public CharacterSheet(UUID characterId, UUID sessionId) {
        this.characterId = characterId;
        this.sessionId = sessionId;
    }

    @Getter
    @Setter
    @NoArgsConstructor
    @AllArgsConstructor
    public static class StatValue {

        private UUID statId;

        private int value;

        /** A temporary change on top of the value, e.g. -4; the value with it stays from 0 to the max value. */
        private int modifier;

        public StatValue(UUID statId, int value) {
            this(statId, value, 0);
        }
    }

    @Getter
    @Setter
    @NoArgsConstructor
    @AllArgsConstructor
    public static class LocationHp {

        private UUID locationId;

        private int maxHp;

        private int currentHp;

        /** Base armor points at the location, from 0 up; gear adds to it. */
        private int ap;

        public LocationHp(UUID locationId, int maxHp, int currentHp) {
            this(locationId, maxHp, currentHp, 0);
        }
    }
}
