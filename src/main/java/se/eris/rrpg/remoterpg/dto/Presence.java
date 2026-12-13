package se.eris.rrpg.remoterpg.dto;

/**
 * How present a participant is, from their heartbeat. CONNECTED while a ping has arrived recently from a board that
 * is shown; AWAY while their boards still ping but none has been shown for a while (every tab in the background, or a
 * heartbeat slowed down); DISCONNECTED once the heartbeat has lapsed. AWAY stays on the server (the Discord turn posts
 * read it): the others see such a participant as connected, never that their tab is hidden (see {@link #shown}).
 */
public enum Presence {
    CONNECTED,
    AWAY,
    DISCONNECTED;

    /** The presence as the others in the campaign see it: connected or not. */
    public Presence shown() {
        return this == AWAY ? CONNECTED : this;
    }
}
