package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.HitLocation;
import se.eris.rrpg.remoterpg.domain.HitLocationTable;
import se.eris.rrpg.remoterpg.domain.PlacementArea;
import se.eris.rrpg.remoterpg.dto.HitLocationDto.Box;
import se.eris.rrpg.remoterpg.store.Rows.GameMapRow;
import se.eris.rrpg.remoterpg.store.Rows.HitLocationRow;
import se.eris.rrpg.remoterpg.store.Rows.HitLocationTableRow;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** The boxes of hit locations and the placement areas of maps are kept in four columns each, all null for none. */
class KindsTests {

    private final UUID campaign = UUID.randomUUID();

    @Test
    void aHitLocationsBoxIsItsFourColumns() {
        HitLocation head = new HitLocation(campaign, UUID.randomUUID(), 1, "Head", 1, 3, 0);
        head.setBox(new Box(3, 0.5, 2, 1.5));

        HitLocationRow row = (HitLocationRow) Kinds.HIT_LOCATION.toStored().apply(head).row();
        assertThat(new double[]{row.boxX(), row.boxY(), row.boxW(), row.boxH()}).containsExactly(3, 0.5, 2, 1.5);
        assertThat(Kinds.HIT_LOCATION.toEntity().apply(Kinds.HIT_LOCATION.toStored().apply(head)).getBox())
                .isEqualTo(new Box(3, 0.5, 2, 1.5));

        head.setBox(null);
        HitLocationRow none = (HitLocationRow) Kinds.HIT_LOCATION.toStored().apply(head).row();
        assertThat(none.boxX()).isNull();
        assertThat(none.boxH()).isNull();
        assertThat(Kinds.HIT_LOCATION.toEntity().apply(Kinds.HIT_LOCATION.toStored().apply(head)).getBox()).isNull();
    }

    @Test
    void aTablesBoxesAreTheirColumns_eachOnItsOwn() {
        HitLocationTable table = new HitLocationTable(campaign, "Humanoid", 20, 0);
        table.setRollBox(new Box(5, 6, 1, 1));

        Stored stored = Kinds.HIT_LOCATION_TABLE.toStored().apply(table);
        HitLocationTableRow row = (HitLocationTableRow) stored.row();
        assertThat(row.totalBoxX()).isNull();
        assertThat(new double[]{row.rollBoxX(), row.rollBoxY(), row.rollBoxW(), row.rollBoxH()})
                .containsExactly(5, 6, 1, 1);
        HitLocationTable read = Kinds.HIT_LOCATION_TABLE.toEntity().apply(stored);
        assertThat(read.getTotalBox()).isNull();
        assertThat(read.getRollBox()).isEqualTo(new Box(5, 6, 1, 1));
    }

    @Test
    void aMapsPlacementAreaIsItsFourColumns_orNoneWhenTheyAreNull() {
        GameMap map = new GameMap(campaign, "Map", 0, true);
        map.setPcArea(new PlacementArea(70, 140, 560, 210));

        Stored stored = Kinds.GAME_MAP.toStored().apply(map);
        GameMapRow row = (GameMapRow) stored.row();
        assertThat(new int[]{row.pcAreaX(), row.pcAreaY(), row.pcAreaWidth(), row.pcAreaHeight()})
                .containsExactly(70, 140, 560, 210);
        assertThat(row.npcAreaX()).isNull();
        GameMap read = Kinds.GAME_MAP.toEntity().apply(stored);
        assertThat(read.getPcArea()).isEqualTo(new PlacementArea(70, 140, 560, 210));
        assertThat(read.getNpcArea()).isNull();
        assertThat(read.getObjectArea()).isNull();
    }
}
