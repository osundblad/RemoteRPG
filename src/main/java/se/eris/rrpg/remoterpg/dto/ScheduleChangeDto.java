package se.eris.rrpg.remoterpg.dto;

/**
 * What came of a GM's change to the planned sessions.
 *
 * @param schedule the campaign's sessions after it
 * @param posted   whether it was posted in the campaign's Discord channel; null when that was not asked for
 * @param why      why it was not posted; null when it was, or was not asked to be
 */
public record ScheduleChangeDto(ScheduleDto schedule, Boolean posted, String why) {
}
