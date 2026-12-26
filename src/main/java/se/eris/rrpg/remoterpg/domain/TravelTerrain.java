package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;

/** The lie of the land in a hex of a travel map. */
public enum TravelTerrain {
    SEA(1, 0),
    LAKE(2, 100),
    PLAIN(3, 100),
    HILLS(4, 400),
    MOUNTAINS(5, 1500),
    PEAKS(6, 3000);

    /** The byte it is stored and sent as; 0 is a hex the players have not explored. */
    private final byte code;
    /** How high it usually is, in meters: the height of a hex the GM gave none. */
    private final int usualAltitude;

    TravelTerrain(int code, int usualAltitude) {
        this.code = (byte) code;
        this.usualAltitude = usualAltitude;
    }

    public byte code() {
        return code;
    }

    public int usualAltitude() {
        return usualAltitude;
    }

    /** Whether the byte stands for a terrain. */
    public static boolean known(byte code) {
        return code >= 1 && code <= values().length;
    }

    /** The terrain the byte stands for (see {@link #known}). */
    public static @NonNull TravelTerrain of(byte code) {
        return values()[code - 1];
    }
}
