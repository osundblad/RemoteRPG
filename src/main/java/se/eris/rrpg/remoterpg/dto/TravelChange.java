package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Builder;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.TravelPicture;
import se.eris.rrpg.remoterpg.domain.TravelRules;
import se.eris.rrpg.remoterpg.domain.TravelTimes;

import java.util.List;
import java.util.UUID;

/**
 * What changed on a travel map; what is null stayed as it was. The players get a change of their own, of only what they
 * know: {@code hexes} then also has what is in the hexes just explored, and nothing in those hidden again.
 *
 * @param hexes       the new values of some hexes
 * @param explored    the numbers of the hexes explored now
 * @param unexplored  the numbers of the hexes that no longer are
 * @param parties     parties that are new, or as they are now
 * @param partiesGone the ids of the parties that are gone, for the players also of those they no longer see
 * @param sites       sites that are new, or as they are now
 * @param sitesGone   the ids of the sites that are gone, for the players also of those they no longer know
 * @param rules       what the GM has chosen for the map; never sent to the players
 * @param times       how long the hexes take to travel, for the players, who are not sent the rules
 * @param suggestions     the routes some players suggest now, in place of what each suggested before
 * @param suggestionsGone the ids of the players who no longer suggest one
 * @param picture         what the GM paints the land over now, without an image for nothing; never sent to the players
 */
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public record TravelChange(@Nullable TravelHexes hexes, @Nullable List<Integer> explored,
                           @Nullable List<Integer> unexplored, @Nullable List<TravelPartyDto> parties,
                           @Nullable List<UUID> partiesGone,
                           @Nullable List<TravelSiteDto> sites, @Nullable List<UUID> sitesGone,
                           @Nullable TravelRules rules, @Nullable TravelTimes times,
                           @Nullable List<TravelSuggestionDto> suggestions,
                           @Nullable List<UUID> suggestionsGone, @Nullable TravelPicture picture) {
}
