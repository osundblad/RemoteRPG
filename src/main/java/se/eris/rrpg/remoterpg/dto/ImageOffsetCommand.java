package se.eris.rrpg.remoterpg.dto;

/** Where the top left corner of the map picture is, in board pixels from the top left corner of the board. */
public record ImageOffsetCommand(int x, int y) {
}
