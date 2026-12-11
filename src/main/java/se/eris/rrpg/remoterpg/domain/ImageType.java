package se.eris.rrpg.remoterpg.domain;

/** What a stored image is used for. */
public enum ImageType {
    /** A token picture. */
    TOKEN,
    /** A map background picture. */
    BACKGROUND,
    /** The picture of an object placed on a map. */
    OBJECT,
    /** A floor's texture. */
    FLOOR,
    /** The picture of a handout. */
    HANDOUT
}
