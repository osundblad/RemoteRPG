package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;

import java.util.Locale;
import java.util.Set;

/**
 * What the entries of one of a campaign's lists are called in what is said about their names: "Every {@code one} needs
 * a name", "{@code label} names can be at most ... characters", "There are two {@code many} called ...".
 */
record ListNoun(String one, String many, String label) {

    static final ListNoun STAT = new ListNoun("stat", "stats", "Stat");
    static final ListNoun SKILL = new ListNoun("skill and group", "skills", "Skill and group");
    static final ListNoun STATE = new ListNoun("state", "states", "State");
    static final ListNoun GEAR = new ListNoun("piece of gear", "pieces of gear", "Gear");
    static final ListNoun CREATURE = new ListNoun("creature", "creatures", "Creature");
    static final ListNoun TABLE = new ListNoun("hit location table", "hit location tables", "Hit location table");
    static final ListNoun LOCATION = new ListNoun("hit location", "hit locations", "Hit location");
    static final ListNoun ROLL = new ListNoun("hit roll", "hit rolls", "Hit roll");

    /**
     * The entry's name, trimmed: one there is, of at most {@code max} characters and (with {@code seen}, which it is
     * added to) not one the list has already, ignoring case.
     */
    String checked(String name, int max, @Nullable Set<String> seen) {
        if (name == null || name.isBlank()) {
            throw Errors.badRequest("Every " + one + " needs a name");
        }
        String trimmed = name.trim();
        if (trimmed.length() > max) {
            throw Errors.badRequest(label + " names can be at most " + max + " characters");
        }
        if (seen != null && !seen.add(trimmed.toLowerCase(Locale.ROOT))) {
            throw Errors.badRequest("There are two " + many + " called " + trimmed);
        }
        return trimmed;
    }
}
