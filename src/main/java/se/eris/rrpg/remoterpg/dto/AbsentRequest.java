package se.eris.rrpg.remoterpg.dto;

/** A player can't make a planned session ({@code absent}), or can after all. */
public record AbsentRequest(boolean absent) {
}
