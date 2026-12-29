package se.eris.rrpg.remoterpg.domain;

import lombok.With;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.List;
import java.util.UUID;

/**
 * A party on a travel map, which is in one hex.
 *
 * @param id      its id on the map; the first party's is the map's own
 * @param kind    whether it is of the players' PCs or of NPCs
 * @param hex     the number of its hex (see {@link TravelGrid}); null until the GM has placed it
 * @param name    what it is called
 * @param imageId its picture, one of the campaign's; null for the ordinary sign
 * @param hidden  whether the players do not know of it, wherever it is; never so for a party of theirs
 * @param behind  how many seconds it is behind the in-game time, which another party has moved on; 0 for one of NPCs
 * @param members the characters of the PCs in it; none for the first party, which has every PC not in another, and for one
 *                of NPCs
 */
@With
public record TravelParty(UUID id, TravelPartyKind kind, @Nullable Integer hex, String name, @Nullable UUID imageId,
                          boolean hidden, long behind, List<UUID> members) {

    public TravelParty {
        members = List.copyOf(members);
    }

    /** The first party of a map, not placed yet. */
    static @NonNull TravelParty first(UUID mapId) {
        return new TravelParty(mapId, TravelPartyKind.PLAYERS, null, TravelMap.THE_PARTY, null, false, 0, List.of());
    }

    public boolean ofPlayers() {
        return kind == TravelPartyKind.PLAYERS;
    }
}
