package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.TravelParty;
import se.eris.rrpg.remoterpg.domain.TravelPartyKind;

import java.util.List;
import java.util.UUID;

/**
 * A party on a travel map (see {@link TravelParty}). The first of the map's parties has the PCs not in another.
 *
 * @param id      its id; missing from files made when a map had one party, as all but the hex, name and picture are
 * @param kind    whether it is of the players' PCs or of NPCs; missing for the players'
 * @param hex     the number of its hex; null until the GM has placed it
 * @param name    what it is called
 * @param imageId its picture; null for the ordinary sign
 * @param hidden  whether the players do not know of it; they are never sent one that is; missing
 *                from such files too, and a party of NPCs is hidden without it
 * @param behind  how many seconds it is behind the in-game time; null for the players, who may not see the time
 * @param members the characters of the PCs in it, none for the first party
 */
public record TravelPartyDto(@Nullable UUID id, @Nullable TravelPartyKind kind, @Nullable Integer hex, String name,
                             @Nullable UUID imageId, @Nullable Boolean hidden, @Nullable Long behind,
                             @Nullable List<UUID> members) {

    public static @NonNull TravelPartyDto from(TravelParty party) {
        return new TravelPartyDto(party.id(), party.kind(), party.hex(), party.name(), party.imageId(), party.hidden(),
                party.behind(), party.members());
    }

    /** The party as the players have it. */
    public @NonNull TravelPartyDto forPlayers() {
        return new TravelPartyDto(id, kind, hex, name, imageId, false, null, members);
    }
}
