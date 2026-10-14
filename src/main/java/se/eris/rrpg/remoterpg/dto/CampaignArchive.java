package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * The {@code campaign.json} of an exported campaign. The archive also holds every image as a file, named by
 * {@link ImageEntry#file()}. Ids are those of the exporting installation; they only link the entries together and
 * are replaced on import. Participants are left out: their rejoin keys are secrets, and an imported campaign starts
 * with only the importing game master.
 *
 * <p>Kept apart from the board DTOs so the file format can stay stable while the websocket protocol changes.
 * Bump {@link #FORMAT_VERSION} when an exported file would no longer be read correctly.
 */
public record CampaignArchive(
        int formatVersion,
        Instant exportedAt,
        String name,
        boolean playersMoveAnyPc,
        boolean playersAddTokens,
        boolean playersDraw,
        int doorThickness,
        Instant createdAt,
        List<ImageEntry> images,
        List<MapEntry> maps) {

    public static final int FORMAT_VERSION = 1;

    /** {@code file} is the path of the image's bytes inside the archive. */
    public record ImageEntry(UUID id, String name, ImageType type, String contentType, String file,
                             Instant createdAt) {
    }

    public record MapEntry(
            UUID id,
            String name,
            UUID mapImageId,
            int worldWidth,
            int worldHeight,
            int originX,
            int originY,
            boolean showGrid,
            double imageScale,
            int imageOffsetX,
            int imageOffsetY,
            double gridOpacity,
            String gridColor,
            boolean fogEnabled,
            boolean autoRecalculateFog,
            boolean revealed,
            int sortOrder,
            Instant createdAt,
            List<TokenEntry> tokens,
            List<WallEntry> walls,
            List<StrokeEntry> strokes,
            List<NoteEntry> notes,
            FogEntry fog) {
    }

    /** Tokens lose their owner: the players they belonged to are not part of the archive. */
    public record TokenEntry(TokenType type, String label, String description, double x, double y, String color,
                             UUID imageId, int visionRadius, Instant createdAt) {
    }

    public record WallEntry(UUID id, double x1, double y1, double x2, double y2, WallKind kind, boolean doorOpen,
                            boolean revealed, String color, Instant createdAt) {
    }

    /** {@code points} is a flat list: x0, y0, x1, y1, ... in map pixel coordinates. */
    public record StrokeEntry(String color, double width, List<Double> points, boolean playerDrawn,
                              Instant createdAt) {
    }

    public record NoteEntry(String title, String playerText, String gmText, double x, double y, boolean revealed,
                            Instant createdAt) {
    }

    /**
     * What the PCs have seen, base64 encoded as stored by the fog service. {@code seenWalls} refers to the walls by
     * their {@link WallEntry#id()}.
     */
    public record FogEntry(String visible, String explored, String seenWalls, String sight) {
    }
}
