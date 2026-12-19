package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.Collection;
import java.util.Collections;
import java.util.EnumSet;
import java.util.Set;

/**
 * A section of the board a campaign may go without ("Tools on the board"): each campaign has its own set, which its
 * GMs change; a new campaign starts with its creator's defaults ({@link UserSettings#newCampaignTools()}). Play, Map,
 * PCs/NPCs and Dice are always there, so they are none of these.
 */
public enum BoardTool {
    DRAW, WALLS, FLOORS, NOTES, HANDOUTS, CLOCKS, SHEET, OBJECTS;

    /** Every tool: what a campaign made before campaigns could go without them has. */
    public static final Set<BoardTool> ALL = Collections.unmodifiableSet(EnumSet.allOf(BoardTool.class));

    /** What a new campaign starts with while its creator has chosen no defaults of their own: Draw. */
    public static final Set<BoardTool> FIRST_DEFAULTS = Collections.unmodifiableSet(EnumSet.of(DRAW));

    /** The tools as an unmodifiable set in their order; null for {@code whenNull}. */
    public static @NonNull Set<BoardTool> setOf(@Nullable Collection<BoardTool> tools, Set<BoardTool> whenNull) {
        if (tools == null) {
            return whenNull;
        }
        EnumSet<BoardTool> set = EnumSet.noneOf(BoardTool.class);
        set.addAll(tools);
        return Collections.unmodifiableSet(set);
    }

    /**
     * The tools of these names, those of no tool left out (a newer client's, or a mistyped campaign file's); null for
     * null.
     */
    public static @Nullable Set<BoardTool> named(@Nullable Collection<String> names) {
        if (names == null) {
            return null;
        }
        EnumSet<BoardTool> set = EnumSet.noneOf(BoardTool.class);
        for (String name : names) {
            for (BoardTool tool : values()) {
                if (tool.name().equals(name)) {
                    set.add(tool);
                }
            }
        }
        return Collections.unmodifiableSet(set);
    }
}
