package se.eris.rrpg.remoterpg.store;

import java.time.Instant;
import java.util.Arrays;
import java.util.Objects;
import java.util.UUID;

/**
 * The rows of the play state's tables as they are in the database, one record per table: each component is a column,
 * named as the column in camel case ({@code origin_x} is {@code originX}), holding what the column holds (an enum by
 * its name, JSON as text). What the store keeps of a campaign, and what it writes (see {@link RowTable}).
 */
public final class Rows {

    private Rows() {
    }

    public record GameSessionRow(UUID id, String name, String joinCode, String rules, String sheetLayout,
                                 String sheetPanelLayout, Instant createdAt, UUID ownerUserId) {
    }

    public record ParticipantRow(UUID id, UUID sessionId, String displayName, String role, String rejoinKeyHash,
                                 Instant createdAt, UUID userId) {
    }

    public record GameMapRow(UUID id, UUID sessionId, String name, UUID mapImageId, int worldWidth, int worldHeight,
                             int originX, int originY, boolean showGrid, double imageScale, int imageOffsetX,
                             int imageOffsetY, double gridOpacity, String gridColor, String backgroundColor,
                             boolean fogEnabled, boolean autoRecalculateFog, int defaultVisionRadius,
                             boolean turnsEnabled, int turn, boolean statesEnabled, boolean stateTurnsGmOnly,
                             boolean revealed, int sortOrder,
                             Integer pcAreaX, Integer pcAreaY, Integer pcAreaWidth, Integer pcAreaHeight,
                             Integer npcAreaX, Integer npcAreaY, Integer npcAreaWidth, Integer npcAreaHeight,
                             Integer objectAreaX, Integer objectAreaY, Integer objectAreaWidth,
                             Integer objectAreaHeight, boolean dark, String ambientLight, int ambientSight,
                             boolean bakedLighting, boolean hatching, String hatchingColor, Instant createdAt,
                             String combat) {
    }

    public record CampaignStateRow(UUID id, UUID sessionId, String name, String icon, boolean hasDuration,
                                   boolean mayAct, int sortOrder, String countsAt) {
    }

    public record CampaignSkillRow(UUID id, UUID sessionId, String name, boolean isGroup, int sortOrder) {
    }

    public record CampaignStatRow(UUID id, UUID sessionId, String name, String abbreviation, int sortOrder) {
    }

    public record CampaignGearRow(UUID id, UUID sessionId, String name, String effects, int sortOrder,
                                  String weaponStats) {
    }

    public record HitLocationTableRow(UUID id, UUID sessionId, String name, int die, int sortOrder,
                                      Double totalBoxX, Double totalBoxY, Double totalBoxW, Double totalBoxH,
                                      Double rollBoxX, Double rollBoxY, Double rollBoxW, Double rollBoxH) {
    }

    public record HitLocationRow(UUID id, UUID sessionId, UUID tableId, int locationNumber, String name, int rollFrom,
                                 int rollTo, int sortOrder, Double boxX, Double boxY, Double boxW, Double boxH) {
    }

    public record CharacterSheetRow(UUID characterId, UUID sessionId, Integer totalHpMax, Integer totalHpCurrent,
                                    int totalAp, UUID hitLocationTableId, String source, String data) {
    }

    /**
     * A sheet's value of a campaign stat. A sheet's stats keep no order of their own: there is one per stat, and they
     * are shown in the order of the campaign's stats.
     */
    public record CharacterStatRow(UUID characterId, UUID statId, int value, int modifier) {
    }

    /**
     * A sheet's hit points at a hit location. They keep no order of their own: there is one per location, and they are
     * shown in the order of the hit location table.
     */
    public record CharacterLocationHpRow(UUID characterId, UUID locationId, int maxHp, int currentHp, int ap) {
    }

    public record TokenRow(UUID id, UUID characterId, UUID sessionId, UUID mapId, String type, String label, double x,
                           double y, double rotation, String color, UUID ownerParticipantId, UUID imageId,
                           int visionRadius, int darkSight, String light, boolean revealed, boolean acted,
                           Instant createdAt) {
    }

    /** A state of a token; {@code sortOrder} keeps the token's states in the order they were set. */
    public record TokenStateRow(UUID tokenId, UUID stateId, Integer turnsLeft, int sortOrder, UUID turnOf) {
    }

    public record TokenWoundRow(UUID tokenId, int sortOrder, String name, int currentHp, int maxHp) {
    }

    public record TokenWeaponRow(UUID tokenId, int sortOrder, String name, String stats) {
    }

    public record WallRow(UUID id, UUID sessionId, UUID mapId, double x1, double y1, double x2, double y2, String kind,
                          boolean doorOpen, boolean revealed, String color, UUID objectId, Instant createdAt,
                          String thickness, String cap) {
    }

    public record MapObjectRow(UUID id, UUID sessionId, UUID mapId, String name, String description, UUID imageId,
                               UUID overheadImageId, String color, double x, double y, double width, double height,
                               double rotation, boolean playersCanMove, boolean locked, boolean revealed,
                               boolean blocksVision, Integer visionLimit, String light, double opacity, boolean round,
                               int stackOrder, Instant createdAt) {
    }

    public record MapFloorRow(UUID id, UUID sessionId, UUID mapId, String name, String points, UUID imageId,
                              double tileSquares, double rotation, double offsetX, double offsetY, double softEdge,
                              double opacity, int stackOrder, Instant createdAt) {
    }

    public record StrokeRow(UUID id, UUID sessionId, UUID mapId, String color, double width, String points,
                            boolean playerDrawn, UUID authorParticipantId, Instant createdAt) {
    }

    public record NoteRow(UUID id, UUID sessionId, UUID mapId, String title, String playerText, String gmText,
                          double x, double y, boolean revealed, Instant createdAt) {
    }

    /** A map's fog state; equal by the contents of its bitmaps. */
    public record FogStateRow(UUID mapId, byte[] visible, byte[] explored, byte[] seenWalls, byte[] sight,
                              byte[] litSight, Instant updatedAt) {

        @Override
        public boolean equals(Object other) {
            return other instanceof FogStateRow that && mapId.equals(that.mapId)
                    && Arrays.equals(visible, that.visible) && Arrays.equals(explored, that.explored)
                    && Arrays.equals(seenWalls, that.seenWalls) && Arrays.equals(sight, that.sight)
                    && Arrays.equals(litSight, that.litSight)
                    && Objects.equals(updatedAt, that.updatedAt);
        }

        @Override
        public int hashCode() {
            return mapId.hashCode();
        }

        @Override
        public String toString() {
            return "FogStateRow[mapId=" + mapId + ", updatedAt=" + updatedAt + "]";
        }
    }
}
