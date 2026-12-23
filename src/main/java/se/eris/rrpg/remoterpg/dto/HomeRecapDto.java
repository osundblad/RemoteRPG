package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;
import java.util.UUID;

/**
 * The latest recap a member may read, for the link on their row of the home page: its title, its player text
 * (Markdown), when the session it tells of started ({@code recapOf}: for a player when the players first saw something
 * of it, or else when it was shown to them), when it was shown to the players, and whether it has a picture (seen in
 * the game only).
 */
public record HomeRecapDto(UUID id, String title, String text, Instant recapOf, Instant shownAt, boolean picture) {
}
