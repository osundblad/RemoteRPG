package se.eris.rrpg.remoterpg.dto;

/** GM only: the color of a map's board where the background picture does not cover it, as {@code #rrggbb}. */
public record BackgroundColorCommand(String color) {
}
