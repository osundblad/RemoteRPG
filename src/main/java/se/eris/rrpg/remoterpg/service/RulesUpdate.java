package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.dto.BoardEvent;

import java.util.List;

/**
 * A saved change of the campaign's rules (stats, skills, hit points) and what follows from it in the same transaction,
 * to be sent in this order: the event for everybody, the sheet layout when the change renamed something placed in it
 * (else null), the sheets it changed (for the GM and the players controlling them), and the tokens with their wounds
 * put on again.
 */
public record RulesUpdate(BoardEvent event, BoardEvent layout, List<CharacterSheets.Change> sheets,
                          List<BoardEvent> wounds) {

    /** A change that leaves the tokens' wounds alone. */
    public static @NonNull RulesUpdate withLayout(BoardEvent event, BoardEvent layout,
                                                  List<CharacterSheets.Change> sheets) {
        return new RulesUpdate(event, layout, sheets, List.of());
    }

    /** A change that renames nothing in the sheet layout. */
    public static @NonNull RulesUpdate withWounds(BoardEvent event, List<CharacterSheets.Change> sheets,
                                                  List<BoardEvent> wounds) {
        return new RulesUpdate(event, null, sheets, wounds);
    }
}
