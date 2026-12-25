package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.UUID;

/**
 * What was done in a campaign since {@code unsavedSince} has not been saved for a while, or (null) all of it is again:
 * its game masters are told (see {@link UnsavedCampaigns}).
 */
public record SavingChanged(UUID sessionId, @Nullable Instant unsavedSince) {
}
