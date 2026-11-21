package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.util.UUID;

/**
 * One of the campaign's hit location tables (humanoid, four-legged animal, ...): the die its {@link HitLocation hit
 * locations} are rolled with, and where Total HP sits in its figure of a body. Each sheet uses one; the first is the
 * default.
 */
@Getter
@Setter
@NoArgsConstructor
public class HitLocationTable {

    private UUID id;

    private UUID sessionId;

    /** Unique in the campaign, ignoring case: files refer to the table by it. */
    private String name;

    /** The number of sides of the die its hit locations are rolled with. */
    private int die;

    private int sortOrder;

    /** The box of Total HP in the figure of a body, in grid cells (in halves); all null when it has none. */
    private Double totalBoxX;
    private Double totalBoxY;
    private Double totalBoxW;
    private Double totalBoxH;

    /** The box of the button that rolls a hit location, in grid cells (in halves); all null when it has none. */
    private Double rollBoxX;
    private Double rollBoxY;
    private Double rollBoxW;
    private Double rollBoxH;

    public HitLocationTable(UUID sessionId, String name, int die, int sortOrder) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.name = name;
        this.die = die;
        this.sortOrder = sortOrder;
    }

    public void setTotalBox(double[] box) {
        totalBoxX = box == null ? null : box[0];
        totalBoxY = box == null ? null : box[1];
        totalBoxW = box == null ? null : box[2];
        totalBoxH = box == null ? null : box[3];
    }

    /** x, y, width and height of the box of Total HP, or null. */
    public double[] getTotalBox() {
        return totalBoxX == null || totalBoxY == null || totalBoxW == null || totalBoxH == null
                ? null : new double[] {totalBoxX, totalBoxY, totalBoxW, totalBoxH};
    }

    public void setRollBox(double[] box) {
        rollBoxX = box == null ? null : box[0];
        rollBoxY = box == null ? null : box[1];
        rollBoxW = box == null ? null : box[2];
        rollBoxH = box == null ? null : box[3];
    }

    /** x, y, width and height of the box of the roll button, or null. */
    public double[] getRollBox() {
        return rollBoxX == null || rollBoxY == null || rollBoxW == null || rollBoxH == null
                ? null : new double[] {rollBoxX, rollBoxY, rollBoxW, rollBoxH};
    }
}
