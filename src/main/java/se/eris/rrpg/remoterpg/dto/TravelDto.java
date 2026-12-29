package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.TravelPicture;
import se.eris.rrpg.remoterpg.domain.TravelRules;
import se.eris.rrpg.remoterpg.domain.TravelTimes;

import java.util.List;

/**
 * What is on a travel map: all its hexes row by row, each layer as Base64 bytes (see {@code TravelMap}), the parties
 * and the sites. For the players a hex they have not explored has terrain 0, no vegetation, the usual altitude and only the
 * rivers and roads it shares with an explored one, {@code sites} are those they know, and {@code rules}, what the GM has
 * chosen for the map, is missing but for {@code times}, how long its hexes take to travel (the GM's are in the rules).
 * {@code suggestions} are the routes the players suggest. {@code sideRoads} are the roads along the hexes' sides and
 * from their corners in to the middle, three bytes a hex, for the players those of the hexes they have explored;
 * missing from files made before there were any. {@code painted}, a bit for each hex, and {@code picture}, what the GM
 * paints the land over, are the GM's alone; files made before there were any lack them, and all their hexes count as
 * painted. {@code party} is only in files made when a map had one party.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record TravelDto(int columns, int rows, byte[] terrain, byte[] vegetation, byte[] altitude, byte[] lines,
                        byte @Nullable [] explored, @Nullable TravelPartyDto party,
                        @Nullable List<TravelSiteDto> sites, @Nullable TravelRules rules,
                        @Nullable TravelTimes times, @Nullable List<TravelSuggestionDto> suggestions,
                        byte @Nullable [] sideRoads, byte @Nullable [] painted, @Nullable TravelPicture picture,
                        @Nullable List<TravelPartyDto> parties) {

    /**
     * The land with its sites for another campaign: nothing explored, no party (whose picture may not be there), and no
     * maps of the sites'. The picture it is painted over goes with it.
     */
    public @NonNull TravelDto fresh() {
        return new TravelDto(columns, rows, terrain, vegetation, altitude, lines, null, null,
                sites == null ? null : sites.stream().map(site -> site == null ? null : new TravelSiteDto(site.id(),
                        site.hex(), site.type(), site.name(), site.playerText(), site.gmText(), site.hidden(), null, site.place()))
                        .toList(),
                rules, null, null, sideRoads, painted, picture, null);
    }
}
