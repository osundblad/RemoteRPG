package se.eris.rrpg.remoterpg.domain;

/**
 * How a wall's free ends are drawn: only the look, as it blocks sight along its line whatever its ends.
 * {@link #BUTT} ends flat right at its end, {@link #ROUND} with a half circle as wide as the wall (as every wall did
 * before walls had ends of their own), {@link #SQUARE} flat but half the wall's width past its end. Where walls meet,
 * they are drawn as one, with no ends there.
 */
public enum WallCap {
    BUTT,
    ROUND,
    SQUARE
}
