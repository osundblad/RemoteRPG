package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * One thing of a campaign that shows one of its pictures, for the Pictures page's "where it is used": what kind of
 * thing, which ({@code id}, of the map for a background, null for the campaign's picture), its name (the map's for a
 * background, the token's, object's, floor's or handout's own; null for the campaign's picture), and the map it is on
 * ({@code mapId}, {@code mapName}, whether the players have not been shown it), none for a handout or the campaign's
 * picture.
 */
public record PictureUse(Kind kind, UUID id, String name, UUID mapId, String mapName, boolean mapHidden) {

    /** What shows the picture. */
    public enum Kind {
        /** A map's background. */
        BACKGROUND,
        TOKEN,
        OBJECT,
        /** An object's picture drawn over the tokens. */
        OVERHEAD,
        /** A floor's texture. */
        FLOOR,
        HANDOUT,
        /** The campaign's own picture, shown with it under Your games. */
        CAMPAIGN
    }
}
