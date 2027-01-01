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
 * @param members the characters in it, none for the first party; none for the players, see {@code players}
 * @param players the players whose PCs are in it, for the players alone; missing (null) for the GMs and in files
 * @param tokens  the tokens of the travel map in it that the players see, for the players alone, as {@code players}
 */
public record TravelPartyDto(@Nullable UUID id, @Nullable TravelPartyKind kind, @Nullable Integer hex, String name,
                             @Nullable UUID imageId, @Nullable Boolean hidden, @Nullable Long behind,
                             @Nullable List<UUID> members, @Nullable List<UUID> players,
                             @Nullable List<UUID> tokens) {

    /** As the GMs have it, and files. */
    public TravelPartyDto(@Nullable UUID id, @Nullable TravelPartyKind kind, @Nullable Integer hex, String name,
                          @Nullable UUID imageId, @Nullable Boolean hidden, @Nullable Long behind,
                          @Nullable List<UUID> members) {
        this(id, kind, hex, name, imageId, hidden, behind, members, null, null);
    }

    public static @NonNull TravelPartyDto from(TravelParty party) {
        return new TravelPartyDto(party.id(), party.kind(), party.hex(), party.name(), party.imageId(), party.hidden(),
                party.behind(), party.members());
    }

    /**
     * The party as the players have it: {@code owners} are the players of the campaign's PCs, and {@code shown} the
     * tokens of the map that they see, both by character.
     */
    public static @NonNull TravelPartyDto forPlayers(TravelParty party, Map<UUID, UUID> owners,
                                                     Map<UUID, UUID> shown) {
        return new TravelPartyDto(party.id(), party.kind(), party.hex(), party.name(), party.imageId(), false, null,
                List.of(), known(party, owners), known(party, shown));
    }

    /** Sorted, so that their order does not tell who joined when. */
    private static @NonNull List<UUID> known(TravelParty party, Map<UUID, UUID> byCharacter) {
        if (!party.ofPlayers()) {
            return List.of(); // the players are not told that anybody is in it
        }
        return party.members().stream().map(byCharacter::get).filter(Objects::nonNull).distinct().sorted().toList();
    }
}
