package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.Map;

/**
 * A character sheet as written in a sheet file: stat values by the stats' abbreviations, skill values by name (in
 * order), the experience collected in skills by name (missing: none), and max HP, in total and by hit location number
 * (e.g. "3"; files from before locations had numbers give the name), with base armor points likewise. Names are
 * matched ignoring case. Any part may be missing. {@code heldExperience}, the experience the GM has given and not
 * granted yet, is only taken from the GM; when it is missing, the skills keep what they had. {@code gear} replaces the
 * sheet's gear; when it is missing, the sheet keeps its gear. {@code weapons} does the same for the sheet's weapons.
 * {@code description} (Markdown) replaces the description of every token of the character, on every map; when it is
 * missing, they keep theirs. {@code fields} are the values of the campaign's attributes by key ({@code ras: Alv});
 * they replace the sheet's, and when missing the sheet keeps its own. {@code resources} is how much the character has
 * of the campaign's resources by name, and {@code resourceMax} its own maximum of those where each character has one
 * (null: it does not have it); the resources given are set, the others kept.
 */
public record SheetInput(Map<String, Integer> stats, Map<String, Integer> skills, Hp hp,
                         Map<String, Integer> experience, Map<String, Integer> heldExperience, List<Gear> gear,
                         List<Gear> weapons, String description, Map<String, String> fields,
                         Map<String, Integer> resources, Map<String, Integer> resourceMax) {

    /** Without resources: the sheet keeps its own. */
    public SheetInput(Map<String, Integer> stats, Map<String, Integer> skills, Hp hp, Map<String, Integer> experience,
                      Map<String, Integer> heldExperience, List<Gear> gear, List<Gear> weapons, String description,
                      Map<String, String> fields) {
        this(stats, skills, hp, experience, heldExperience, gear, weapons, description, fields, null, null);
    }

    /**
     * Max HP, and base armor points: {@code ap} of Total HP and {@code locationAp} by hit location of the hit location
     * table called {@code table} (ignoring case; missing or unknown: the campaign's first).
     */
    public record Hp(Integer total, Map<String, Integer> locations, Integer ap, Map<String, Integer> locationAp,
                     String table) {

        public Hp(Integer total, Map<String, Integer> locations) {
            this(total, locations, null, null, null);
        }
    }

    /**
     * A piece of gear as a file gives it: on unless {@code on} is false; armor points {@code ap} at every location (or
     * Total HP) and {@code locationAp} by hit location number; stat changes by abbreviation and skill changes by name.
     * A weapon also has {@code damage}, e.g. "1T8", and a max {@code durability}; {@code durabilityCurrent} is how
     * much of it is left (missing: as much as the sheet's weapon of the same name had, else all of it); {@code skill}
     * names the sheet's skill it is used with, and {@code type} how it is used: melee, thrown or ranged.
     */
    public record Gear(String name, Boolean on, Integer ap, Map<Integer, Integer> locationAp,
                       Map<String, Integer> stats, Map<String, Integer> skills, String damage, Integer durability,
                       Integer durabilityCurrent, String skill, String type) {

        /** A piece without a weapon type. */
        public Gear(String name, Boolean on, Integer ap, Map<Integer, Integer> locationAp, Map<String, Integer> stats,
                    Map<String, Integer> skills, String damage, Integer durability, Integer durabilityCurrent,
                    String skill) {
            this(name, on, ap, locationAp, stats, skills, damage, durability, durabilityCurrent, skill, null);
        }
    }
}
