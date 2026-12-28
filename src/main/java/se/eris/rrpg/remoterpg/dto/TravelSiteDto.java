package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.TravelSite;
import se.eris.rrpg.remoterpg.domain.TravelSiteType;

import java.util.UUID;

/**
 * A place on a travel map, as the GM saves it and as it is sent. {@code gmText} and {@code localMapId} are null for the
 * players, who are never sent one that is {@code hidden}. {@code place} is where in its hex it is (see
 * {@link TravelSite}); missing (null) for the middle.
 */
public record TravelSiteDto(UUID id, int hex, TravelSiteType type, String name, String playerText,
                            @Nullable String gmText, boolean hidden, @Nullable UUID localMapId,
                            @Nullable Integer place) {

    public static @NonNull TravelSiteDto from(TravelSite site) {
        return new TravelSiteDto(site.getId(), site.getHex(), site.getType(), site.getName(), site.getPlayerText(),
                site.getGmText(), site.isHidden(), site.getLocalMapId(), site.getPlace());
    }

    /** The site without what is the GM's alone. */
    public @NonNull TravelSiteDto forPlayers() {
        return new TravelSiteDto(id, hex, type, name, playerText, null, false, null, place);
    }
}
