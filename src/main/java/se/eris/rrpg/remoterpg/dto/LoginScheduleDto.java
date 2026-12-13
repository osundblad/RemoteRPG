package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** The planned sessions of one of the campaigns on the home page, by the participant the browser or user is in it. */
public record LoginScheduleDto(UUID participantId, ScheduleDto schedule) {
}
