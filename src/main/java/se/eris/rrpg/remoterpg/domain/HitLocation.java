package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.util.UUID;

/** A hit location of one of the campaign's tables (head, chest, ...) and the rolls of the table's die that hit it. */
@Entity
@Table(name = "hit_location")
@Getter
@Setter
@NoArgsConstructor
public class HitLocation extends NewEntity {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID sessionId;

    /** The {@link HitLocationTable} it is in. */
    @Column(nullable = false)
    private UUID tableId;

    /** Unique in the table and never changed: files refer to the location by it, so it may be renamed and moved. */
    @Column(name = "location_number", nullable = false)
    private int number;

    @Column(nullable = false)
    private String name;

    /** The lowest and highest roll that hits this location, both included. */
    @Column(nullable = false)
    private int rollFrom;

    @Column(nullable = false)
    private int rollTo;

    @Column(nullable = false)
    private int sortOrder;

    /** Its box in the table's figure of a body, in grid cells (in halves); all null when it has none. */
    @Column(name = "box_x")
    private Double boxX;
    @Column(name = "box_y")
    private Double boxY;
    @Column(name = "box_w")
    private Double boxW;
    @Column(name = "box_h")
    private Double boxH;

    public HitLocation(UUID sessionId, UUID tableId, int number, String name, int rollFrom, int rollTo,
                       int sortOrder) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.tableId = tableId;
        this.number = number;
        this.name = name;
        this.rollFrom = rollFrom;
        this.rollTo = rollTo;
        this.sortOrder = sortOrder;
    }

    public void setBox(double[] box) {
        boxX = box == null ? null : box[0];
        boxY = box == null ? null : box[1];
        boxW = box == null ? null : box[2];
        boxH = box == null ? null : box[3];
    }

    /** x, y, width and height, or null. */
    public double[] getBox() {
        return boxX == null || boxY == null || boxW == null || boxH == null
                ? null : new double[] {boxX, boxY, boxW, boxH};
    }
}
