package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Instant;

/**
 * GM: a session to plan, or the new time of one planned.
 *
 * @param timeZone the clock it is planned by (an IANA name such as Europe/Stockholm), which becomes the campaign's
 * @param note     a line for the players; empty or null for none
 * @param post     whether to post it in the campaign's Discord channel
 */
public record PlanSessionRequest(@NotNull Instant startsAt, int minutes, @NotBlank @Size(max = 64) String timeZone,
                                 @Size(max = 400) String note, boolean post) {
}
