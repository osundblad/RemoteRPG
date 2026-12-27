package se.eris.rrpg.remoterpg.domain;

/** What a map is for. Chosen when it is made, and never changed. */
public enum MapKind {
    /** A place, with tokens, walls and fog of war: every map from before travel maps. */
    BOARD,
    /** A land the whole party travels over as one, hex by hex (see {@link TravelMap}). */
    TRAVEL
}
