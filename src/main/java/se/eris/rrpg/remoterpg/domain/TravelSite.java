package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.UUID;

/**
 * A place on a travel map, as a town or a cave; a hex has one at most. The players know it once they have explored its
 * hex, unless it is {@link #hidden}, and the GM's text never.
 */
@Getter
@Setter
@NoArgsConstructor
public class TravelSite {

    public static final int MIDDLE = 0;
    public static final int LAST_CORNER = 6;

    private UUID id;

    private UUID sessionId;

    private UUID mapId;

    /** The number of its hex (see {@link TravelGrid}). */
    private int hex;

    /**
     * Where in its hex it is: {@link #MIDDLE}, or at one of the corners, 1 to {@link #LAST_CORNER}: round the hex from
     * the one at its top (pointy top) or at its left (flat top), as {@code hexCorners} in the client has them.
     */
    private int place;

    private TravelSiteType type;

    private String name;

    /** Markdown for whoever knows the site. */
    private String playerText = "";

    /** Markdown for the GM only; never sent to players. */
    private String gmText = "";

    /** Whether the players do not know of it even when they have explored its hex, as a secret cave. */
    private boolean hidden;

    /** The map of the place itself, one of the campaign's; null for none. */
    private @Nullable UUID localMapId;

    private Instant createdAt;

    public TravelSite(UUID id, UUID sessionId, UUID mapId) {
        this.id = id;
        this.sessionId = sessionId;
        this.mapId = mapId;
        this.createdAt = Instant.now();
    }
}
