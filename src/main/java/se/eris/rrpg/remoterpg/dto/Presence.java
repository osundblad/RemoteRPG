package se.eris.rrpg.remoterpg.dto;

/**
 * How present a participant is, from their heartbeat. CONNECTED while a ping has arrived recently; AWAY once the
 * heartbeat has been quiet for a while (the browser may be in the background); DISCONNECTED once it has lapsed.
 */
public enum Presence {
    CONNECTED,
    AWAY,
    DISCONNECTED
}
