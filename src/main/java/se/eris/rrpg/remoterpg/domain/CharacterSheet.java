package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.Convert;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Embeddable;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OrderColumn;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * A PC's or NPC's description, stats, skills and hit points, shared by the character's tokens on every map. Max HP
 * comes from the sheet file; current HP is kept here as the campaign goes on. Values of deleted stats and hit locations
 * go with them. HP at the locations of other tables than the sheet's are kept, unused, for when it uses that table
 * again.
 */
@Entity
@Table(name = "character_sheet")
@Getter
@Setter
@NoArgsConstructor
public class CharacterSheet {

    @Id
    private UUID characterId;

    @Column(nullable = false)
    private UUID sessionId;

    /** Null when the sheet has no Total HP. */
    private Integer totalHpMax;

    private Integer totalHpCurrent;

    /** Base armor points of Total HP, from 0 up; gear adds to it. */
    @Column(nullable = false)
    private int totalAp;

    /** The {@link HitLocationTable} the character's hit locations come from; null: the campaign's first. */
    private UUID hitLocationTableId;

    /** Markdown about the character, shown on all its tokens to everybody who sees one. */
    @Column(nullable = false)
    private String description = "";

    /**
     * The sheet file (or edit) last put on the sheet, as JSON, so values the campaign had no stat or hit location for
     * then can be used when it gets them; null for none.
     */
    private String source;

    @ElementCollection
    @CollectionTable(name = "character_stat", joinColumns = @JoinColumn(name = "character_id"))
    private List<StatValue> stats = new ArrayList<>();

    /** In the sheet's order, kept as JSON; replaced as a whole when one changes. */
    @Convert(converter = SkillValuesConverter.class)
    @Column(nullable = false)
    private List<SkillValue> skills = List.of();

    /**
     * What needs no index or foreign key, as JSON in one column: for now the values of the campaign's sheet fields
     * (see {@link SheetData}); the skills are to move here too.
     */
    @Convert(converter = SheetDataConverter.class)
    private SheetData data = SheetData.EMPTY;

    @ElementCollection
    @CollectionTable(name = "character_location_hp", joinColumns = @JoinColumn(name = "character_id"))
    private List<LocationHp> locations = new ArrayList<>();

    @ElementCollection
    @CollectionTable(name = "character_gear", joinColumns = @JoinColumn(name = "character_id"))
    @OrderColumn(name = "sort_order")
    private List<Gear> gear = new ArrayList<>();

    public CharacterSheet(UUID characterId, UUID sessionId) {
        this.characterId = characterId;
        this.sessionId = sessionId;
    }

    @Embeddable
    @Getter
    @Setter
    @NoArgsConstructor
    @AllArgsConstructor
    public static class StatValue {

        @Column(nullable = false)
        private UUID statId;

        @Column(nullable = false)
        private int value;

        /** A temporary change on top of the value, e.g. -4; the value with it stays from 0 to the max value. */
        @Column(nullable = false)
        private int modifier;

        public StatValue(UUID statId, int value) {
            this(statId, value, 0);
        }
    }

    /**
     * A skill's value; {@code experience} collected in it, from 0 up; and {@code heldExperience}, from 0 up, which the
     * GM has given in it and not granted yet: only the GM sees it. A missing number is 0.
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record SkillValue(String name, Integer value, Integer experience, Integer heldExperience) {

        public SkillValue {
            value = value == null ? 0 : value;
            experience = experience == null ? 0 : experience;
            heldExperience = heldExperience == null ? 0 : heldExperience;
        }

        public SkillValue withName(String name) {
            return new SkillValue(name, value, experience, heldExperience);
        }

        public SkillValue withExperience(int experience) {
            return new SkillValue(name, value, experience, heldExperience);
        }

        public SkillValue withHeldExperience(int heldExperience) {
            return new SkillValue(name, value, experience, heldExperience);
        }
    }

    @Embeddable
    @Getter
    @Setter
    @NoArgsConstructor
    @AllArgsConstructor
    public static class LocationHp {

        @Column(nullable = false)
        private UUID locationId;

        @Column(nullable = false)
        private int maxHp;

        @Column(nullable = false)
        private int currentHp;

        /** Base armor points at the location, from 0 up; gear adds to it. */
        @Column(nullable = false)
        private int ap;

        public LocationHp(UUID locationId, int maxHp, int currentHp) {
            this(locationId, maxHp, currentHp, 0);
        }
    }

    /**
     * A piece of gear on the sheet, its changes applying only while it is on ({@code active}). A weapon also has its
     * {@link WeaponStats}: damage, skill and durability left (null: not a weapon).
     */
    @Embeddable
    @Getter
    @Setter
    @NoArgsConstructor
    @AllArgsConstructor
    public static class Gear {

        @Column(nullable = false)
        private UUID id;

        @Column(nullable = false)
        private String name;

        @Column(nullable = false)
        private boolean active;

        @Convert(converter = GearEffectsConverter.class)
        @Column(nullable = false)
        private GearEffects effects;

        @Convert(converter = WeaponStatsConverter.class)
        @Column(name = "weapon_stats")
        private WeaponStats weapon;

        public Gear(UUID id, String name, boolean active, GearEffects effects) {
            this(id, name, active, effects, null);
        }

        public boolean isWeapon() {
            return weapon != null;
        }
    }
}
