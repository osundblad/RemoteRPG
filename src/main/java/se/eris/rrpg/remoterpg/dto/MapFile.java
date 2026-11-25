package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.dto.CampaignArchive.ImageEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.MapEntry;

import java.time.Instant;
import java.util.List;

/**
 * The {@code map.json} of a map file: one map, as a campaign's archive has it but for what belongs to a campaign or a game
 * in progress (sheets, owners, fog, turns taken), and the pictures it uses. {@code format} tells it from other JSON.
 */
public record MapFile(String format, Integer version, Instant exportedAt, MapEntry map, List<ImageEntry> images) {

    public static final String FORMAT = "rrpg-map";
    public static final int VERSION = 1;
}
