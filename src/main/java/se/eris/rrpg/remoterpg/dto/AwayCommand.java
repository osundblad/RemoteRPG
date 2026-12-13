package se.eris.rrpg.remoterpg.dto;

/** Says the sender is away from the table for a moment, or back. */
public record AwayCommand(boolean away) {
}
