package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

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
                                 String sheetPanelLayout, Instant createdAt, UUID ownerUserId,
                                 String gameTime, Instant trashedAt, boolean trashedByAdmin,
                                 UUID offeredToUserId, Instant ownerLeftAt) {
    }

    public record ParticipantRow(UUID id, UUID sessionId, String displayName, String role, String rejoinKeyHash,
                                 Instant createdAt, UUID userId, Instant archivedAt) {
    }

    /** A map: what is not a GM option in columns of its own, the options as JSON ({@code rules}, see MapRules). */
    public record GameMapRow(UUID id, UUID sessionId, String name, UUID mapImageId, int worldWidth, int worldHeight,
                             int originX, int originY, int turn, boolean revealed, int sortOrder, String rules,
                             Instant createdAt, String combat) {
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

    /**
     * A library creature: {@code sourceProjectId} and {@code sourceForm} are the table project's form it was copied
     * from, both null for none.
     */
    public record CampaignCreatureRow(UUID id, UUID sessionId, String name, String form, String description,
                                      double size, String color, UUID imageId, UUID sourceProjectId,
                                      String sourceForm) {
    }

    public record HitLocationTableRow(UUID id, UUID sessionId, String name, String rolls, int sortOrder,
                                      Double totalBoxX, Double totalBoxY, Double totalBoxW, Double totalBoxH,
                                      Double rollBoxX, Double rollBoxY, Double rollBoxW, Double rollBoxH) {
    }

    public record HitLocationRow(UUID id, UUID sessionId, UUID tableId, int locationNumber, String name, String rolls,
                                 int sortOrder, Double boxX, Double boxY, Double boxW, Double boxH) {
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
                           Instant createdAt, double size, int elevation) {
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
                          String thickness, String cap, String bends, UUID curveId) {
    }

    public record MapObjectRow(UUID id, UUID sessionId, UUID mapId, String name, String description, UUID imageId,
                               UUID overheadImageId, String color, double x, double y, double width, double height,
                               double rotation, boolean playersCanMove, boolean locked, boolean revealed,
                               boolean blocksVision, Integer visionLimit, String light, double opacity, boolean round,
                               int stackOrder, Instant createdAt, String attributes) {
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

    public record HandoutRow(UUID id, UUID sessionId, String title, String playerText, String gmText, UUID imageId,
                             boolean revealed, boolean toAll, Instant shownAt, Instant createdAt, Instant recapOf,
                             boolean discordPost) {
    }

    public record ClockRow(UUID id, UUID sessionId, String name, int segments, int filled, String kind, boolean shown,
                           boolean pinned, boolean playersFill, Instant createdAt) {
    }

    /** A player a handout is for. They keep no order of their own: they are shown in the order of the campaign's. */
    public record HandoutPlayerRow(UUID handoutId, UUID participantId) {
    }

    /** A map's fog state; equal by the contents of its bitmaps. */
    public record FogStateRow(UUID mapId, byte[] visible, byte[] explored, byte @Nullable [] dim, byte[] seenWalls,
                              Instant updatedAt) {

        @Override
        public boolean equals(Object other) {
            return other instanceof FogStateRow that && mapId.equals(that.mapId)
                    && Arrays.equals(visible, that.visible) && Arrays.equals(explored, that.explored)
                    && Arrays.equals(dim, that.dim) && Arrays.equals(seenWalls, that.seenWalls)
                    && Objects.equals(updatedAt, that.updatedAt);
        }

        @Override
        public int hashCode() {
            return mapId.hashCode();
        }

        @Override
        public @NonNull String toString() {
            return "FogStateRow[mapId=" + mapId + ", updatedAt=" + updatedAt + "]";
        }
    }

    /** What is on a travel map; equal by the contents of its layers. */
    public record TravelMapRow(UUID mapId, int columns, int rows, byte[] terrain, byte[] vegetation, byte[] altitude,
                               byte[] lines, byte[] explored, UUID pictureId, Double pictureScale, Integer pictureOffsetX,
                               Integer pictureOffsetY, byte[] painted, byte[] sideRoads) {

        @Override
        public boolean equals(Object other) {
            return other instanceof TravelMapRow that && mapId.equals(that.mapId) && columns == that.columns
                    && rows == that.rows && Arrays.equals(terrain, that.terrain)
                    && Arrays.equals(vegetation, that.vegetation) && Arrays.equals(altitude, that.altitude)
                    && Arrays.equals(lines, that.lines) && Arrays.equals(explored, that.explored)
                    && Objects.equals(pictureId, that.pictureId)
                    && Objects.equals(pictureScale, that.pictureScale)
                    && Objects.equals(pictureOffsetX, that.pictureOffsetX)
                    && Objects.equals(pictureOffsetY, that.pictureOffsetY) && Arrays.equals(painted, that.painted)
                    && Arrays.equals(sideRoads, that.sideRoads);
        }

        @Override
        public int hashCode() {
            return mapId.hashCode();
        }

        @Override
        public @NonNull String toString() {
            return "TravelMapRow[mapId=" + mapId + ", " + columns + " x " + rows + "]";
        }
    }

    /** A party of a travel map; {@code sortOrder} keeps them in the order they were made, the first one first. */
    public record TravelPartyRow(UUID mapId, UUID id, int sortOrder, String kind, Integer hex, String name, UUID imageId,
                                 boolean hidden, long behind) {
    }

    /** A PC in a party of a travel map other than the first, by its character. */
    public record TravelPartyMemberRow(UUID mapId, UUID partyId, UUID characterId, int sortOrder) {
    }

    public record TravelSiteRow(UUID id, UUID sessionId, UUID mapId, int hex, String type, String name,
                                String playerText, String gmText, boolean hidden, UUID localMapId, Instant createdAt,
                                int place) {
    }
}
