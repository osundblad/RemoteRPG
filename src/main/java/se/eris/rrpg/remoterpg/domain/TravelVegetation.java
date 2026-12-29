package se.eris.rrpg.remoterpg.domain;

/** What grows in a hex of a travel map. */
public enum TravelVegetation {
    NONE,
    GRASSLAND,
    FARMLAND,
    FOREST,
    CONIFERS,
    JUNGLE,
    MARSH,
    DESERT,
    TUNDRA,
    ICE,
    /** On water alone. */
    REEF;

    /** The byte it is stored and sent as: its place here, so new ones go last. */
    public byte code() {
        return (byte) ordinal();
    }

    /** Whether the byte stands for one of them. */
    public static boolean known(byte code) {
        return code >= 0 && code < values().length;
    }
}
