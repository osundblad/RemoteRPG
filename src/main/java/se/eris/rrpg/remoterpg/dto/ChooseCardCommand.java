package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/**
 * The game master gives an entry of a fight a card of the deck they choose (see the rules' deck for the numbers), such
 * as card 1 for an ambusher; an entry holding that card gets the chosen one's in exchange.
 */
public record ChooseCardCommand(@Nullable UUID entryId, Integer card) implements EntryCommand {
}
