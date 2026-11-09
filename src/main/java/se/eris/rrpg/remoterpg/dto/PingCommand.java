package se.eris.rrpg.remoterpg.dto;

/** A participant points at a spot on a map. {@code pull} (GM only) also brings everybody's view to it. */
public record PingCommand(double x, double y, Boolean pull) {

    public PingCommand(double x, double y) {
        this(x, y, null);
    }

    public boolean pulls() {
        return Boolean.TRUE.equals(pull);
    }
}
