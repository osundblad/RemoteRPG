package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.TravelParty;
import se.eris.rrpg.remoterpg.domain.TravelPartyKind;

import java.util.List;
import java.util.Map;
import java.util.Objects;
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
 * @param members the characters of the PCs in it, none for the first party; none for the players, see {@code players}
 * @param players the players whose PCs are in it, for the players alone; missing (null) for the GMs and in files
 */
public record TravelPartyDto(@Nullable UUID id, @Nullable TravelPartyKind kind, @Nullable Integer hex, String name,
                             @Nullable UUID imageId, @Nullable Boolean hidden, @Nullable Long behind,
                             @Nullable List<UUID> members, @Nullable List<UUID> players) {

    public static @NonNull TravelPartyDto from(TravelParty party) {
        return new TravelPartyDto(party.id(), party.kind(), party.hex(), party.name(), party.imageId(), party.hidden(),
                party.behind(), party.members(), null);
    }

    /** The party as the players have it: {@code owners} are the players of the campaign's PCs, by character. */
    public static @NonNull TravelPartyDto forPlayers(TravelParty party, Map<UUID, UUID> owners) {
        return new TravelPartyDto(party.id(), party.kind(), party.hex(), party.name(), party.imageId(), false, null,
                List.of(), party.members().stream().map(owners::get).filter(Objects::nonNull).distinct().sorted().toList());
    }
}
