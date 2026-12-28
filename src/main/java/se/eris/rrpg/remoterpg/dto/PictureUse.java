package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * One thing of a campaign that shows one of its pictures, for the Pictures page's "where it is used": what kind of
 * thing, which ({@code id}, of the map for a background, null for the campaign's picture), its name (the map's for a
 * background or what a travel map is painted over, the token's, object's, floor's, handout's, creature's or party's own; null for the campaign's picture), and the
 * map it is on ({@code mapId}, {@code mapName}, whether the players have not been shown it), none for a handout, a
 * creature or the campaign's picture.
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
        /** A creature of the campaign's creature library. */
        CREATURE,
        /** The party on a travel map. */
        PARTY,
        /** What the GM paints a travel map over, which the players never see. */
        PAINTED_OVER,
        /** The campaign's own picture, shown with it under Your campaigns. */
        CAMPAIGN
    }
}
