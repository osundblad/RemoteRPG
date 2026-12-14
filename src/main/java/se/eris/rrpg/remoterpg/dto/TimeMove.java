package se.eris.rrpg.remoterpg.dto;

/**
 * The GM moves the in-game time: on (or back) by {@code seconds}, or to the time {@code to}, in seconds from Day 1 at
 * 00:00. One of them.
 */
public record TimeMove(Long seconds, Long to) {
}
