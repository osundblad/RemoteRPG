package se.eris.rrpg.remoterpg.dto;

/**
 * A board's heartbeat. {@code hidden} is whether the browser shows another tab or window in front of it; missing (an
 * older client) counts as shown.
 */
public record HeartbeatCommand(Boolean hidden) {

    public boolean isHidden() {
        return Boolean.TRUE.equals(hidden);
    }
}
