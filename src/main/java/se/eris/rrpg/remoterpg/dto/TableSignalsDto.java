package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * Who in the campaign said they are away, and whose hands are up, the first raised first: the participants' ids.
 */
public record TableSignalsDto(List<UUID> away, List<UUID> hands) {

    /** Nobody away, no hands up. */
    public static final TableSignalsDto NONE = new TableSignalsDto(List.of(), List.of());

    public TableSignalsDto {
        away = List.copyOf(away);
        hands = List.copyOf(hands);
    }
}
