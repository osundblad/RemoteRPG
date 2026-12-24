package se.eris.rrpg.remoterpg.store;

import java.util.Set;
import java.util.List;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.GameSession;
import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.HitRoll;
import se.eris.rrpg.remoterpg.domain.MapRules;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
import se.eris.rrpg.remoterpg.domain.HitLocation;
import se.eris.rrpg.remoterpg.domain.HitLocationTable;
import se.eris.rrpg.remoterpg.domain.PlacementArea;
import se.eris.rrpg.remoterpg.domain.RollRange;
import se.eris.rrpg.remoterpg.dto.HitLocationDto.Box;
import se.eris.rrpg.remoterpg.store.Rows.GameMapRow;
import se.eris.rrpg.remoterpg.store.Rows.HitLocationRow;
import se.eris.rrpg.remoterpg.store.Rows.HitLocationTableRow;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.assertThat;

/** The boxes of hit locations and the placement areas of maps are kept in four columns each, all null for none. */
class KindsTests {

    private final UUID campaign = UUID.randomUUID();

    @Test
    void aHitLocationsBoxIsItsFourColumns() {
        HitLocation head = new HitLocation(campaign, UUID.randomUUID(), 1, "Head", RollRange.only(1, 3), 0);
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
        HitLocationTable table = new HitLocationTable(campaign, "Humanoid", HitRoll.only(20), 0);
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
    void aMapsOptionsAreOneJsonValue_andComeBackAsTheyWere() {
        GameMap map = new GameMap(campaign, "Map", 0, true);
        map.setShowGrid(false);
        map.setImageScale(1.25);
        map.setImageOffsetX(-35);
        map.setImageOffsetY(70);
        map.setGridOpacity(0.8);
        map.setGridColor("#ff8800");
        map.setBackgroundColor("#123abc");
        map.setFogEnabled(true);
        map.setAutoRecalculateFog(true);
        map.setDefaultVisionRadius(9);
        map.setTurnsEnabled(true);
        map.setStatesEnabled(true);
        map.setStateTurnsGmOnly(false);
        map.setPcArea(new PlacementArea(70, 140, 560, 210));
        map.setObjectArea(new PlacementArea(0, 0, 140, 70));
        map.setDark(true);
        map.setAmbientLight("#202020");
        map.setAmbientSight(40);
        map.setBakedLighting(true);
        map.setHatching(true);
        map.setHatchingColor("#3a2f25");
        map.setTurn(4);

        Stored stored = Kinds.GAME_MAP.toStored().apply(map);
        GameMapRow row = (GameMapRow) stored.row();
        assertThat(row.rules()).contains("\"pcArea\":{\"x\":70,\"y\":140,\"width\":560,\"height\":210}")
                .contains("\"npcArea\":null").contains("\"hatchingColor\":\"#3a2f25\"");
        // The turn is play, not an option: a column of its own.
        assertThat(row.turn()).isEqualTo(4);
        assertThat(row.rules()).doesNotContain("turn\":4");

        GameMap read = Kinds.GAME_MAP.toEntity().apply(stored);
        assertThat(MapRules.of(read)).isEqualTo(MapRules.of(map));
        assertThat(read.getNpcArea()).isNull();
        assertThat(read.getTurn()).isEqualTo(4);
    }

    @Test
    void aMapGetsTheDefaultOfEachOptionItsJsonLacks_andAnOptionItNoLongerKnowsIsLeftAside() {
        GameMap fresh = new GameMap(campaign, "Map", 0, true);
        GameMapRow row = (GameMapRow) Kinds.GAME_MAP.toStored().apply(fresh).row();
        // A new map has walls stop the players' tokens; one saved before that option lets them through.
        assertThat(MapRules.of(fresh)).usingRecursiveComparison().ignoringFields("wallsStopTokens")
                .isEqualTo(MapRules.DEFAULT);
        assertThat(MapRules.of(fresh).wallsStopTokens()).isTrue();

        for (String rules : new String[]{"{}", "", null, "{\"gridColor\":\"#ff8800\",\"someday\":true}"}) {
            GameMapRow stored = new GameMapRow(row.id(), row.sessionId(), row.name(), row.mapImageId(),
                    row.worldWidth(), row.worldHeight(), row.originX(), row.originY(), row.turn(), row.revealed(),
                    row.sortOrder(), rules, row.createdAt(), row.combat());
            GameMap read = Kinds.GAME_MAP.toEntity().apply(Stored.of(stored));
            assertThat(MapRules.of(read)).isEqualTo(rules != null && rules.contains("ff8800")
                    ? new MapRules(null, null, null, null, null, "#ff8800", null, null, null, null, null, null, null,
                    null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null,
                    null)
                    : MapRules.DEFAULT);
        }
        GameMapRow snapped = new GameMapRow(row.id(), row.sessionId(), row.name(), row.mapImageId(), row.worldWidth(),
                row.worldHeight(), row.originX(), row.originY(), row.turn(), row.revealed(), row.sortOrder(),
                "{\"tokenSnap\":\"HALF\"}", row.createdAt(), row.combat());
        GameMap read = Kinds.GAME_MAP.toEntity().apply(Stored.of(snapped));
        assertThat(read.getTokenSnap()).isEqualTo(TokenSnap.HALF);
        assertThat(Kinds.GAME_MAP.toStored().apply(read).row()).extracting(r -> ((GameMapRow) r).rules()).asString()
                .contains("\"tokenSnap\":\"HALF\"");
    }

    @Test
    void aCampaignIsWrittenAtOnceWhenMadeOrDeleted_orWhenWhatItIsFoundByChanges_andLaterWhenPlayChangesIt() {
        GameSession session = new GameSession("Campaign", "JOIN1");
        Stored before = Kinds.GAME_SESSION.toStored().apply(session);
        session.setTime(session.getTime().withWaiting(UUID.randomUUID(), 60));
        Stored played = Kinds.GAME_SESSION.toStored().apply(session);
        session.setName("Renamed");
        Stored renamed = Kinds.GAME_SESSION.toStored().apply(session);

        assertThat(Kinds.GAME_SESSION.atOnce(null, before)).as("made").isTrue();
        assertThat(Kinds.GAME_SESSION.atOnce(before, null)).as("deleted").isTrue();
        assertThat(Kinds.GAME_SESSION.atOnce(before, played)).as("the game time").isFalse();
        assertThat(Kinds.GAME_SESSION.atOnce(played, renamed)).as("its name").isTrue();
        assertThat(Kinds.GAME_SESSION.atOnceColumns()).contains("join_code", "owner_user_id", "trashed_at");
    }

    @Test
    void aMapIsWrittenAtOnceOnlyWhenMadeOrDeleted() {
        GameMap map = new GameMap(campaign, "Map", 0, true);
        Stored before = Kinds.GAME_MAP.toStored().apply(map);
        map.setTurn(7);
        map.setName("Renamed");
        map.setRevealed(false);
        Stored after = Kinds.GAME_MAP.toStored().apply(map);

        assertThat(Kinds.GAME_MAP.atOnce(null, before)).isTrue();
        assertThat(Kinds.GAME_MAP.atOnce(before, null)).isTrue();
        assertThat(Kinds.GAME_MAP.atOnce(before, after)).isFalse();
    }

    @Test
    void membersAndSettingsAreAlwaysWrittenAtOnce_andWhatIsOnAMapAlwaysLater() {
        Stored any = Kinds.GAME_MAP.toStored().apply(new GameMap(campaign, "Map", 0, true));

        assertThat(List.of(Kinds.PARTICIPANT, Kinds.CAMPAIGN_STATE, Kinds.CAMPAIGN_SKILL, Kinds.CAMPAIGN_STAT,
                Kinds.CAMPAIGN_GEAR, Kinds.CAMPAIGN_CREATURE, Kinds.HIT_LOCATION_TABLE, Kinds.HIT_LOCATION))
                .allMatch(kind -> kind.atOnce(any, any));
        assertThat(Kinds.ALL).filteredOn(kind -> !kind.atOnce(null, any) && !kind.atOnce(any, null))
                .extracting(Kind::policy).isNotEmpty().containsOnly(Kind.Policy.DELAYED);
        assertThat(Kinds.ALL).filteredOn(kind -> kind.policy() == Kind.Policy.STRUCTURE)
                .containsExactly(Kinds.GAME_SESSION, Kinds.GAME_MAP);
    }

    @Test
    void onlyAKindWrittenPartlyAtOnceNamesColumns_andOnlyColumnsOfItsTable() {
        assertThatThrownBy(() -> wallsWrittenAtOnce(Kind.Policy.DELAYED, "x1"))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("STRUCTURE");
        assertThatThrownBy(() -> wallsWrittenAtOnce(Kind.Policy.STRUCTURE, "no_such_column"))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("no_such_column");
        assertThat(wallsWrittenAtOnce(Kind.Policy.STRUCTURE, "x1").atOnceColumns()).containsExactly("x1");
    }

    private static Kind<Wall> wallsWrittenAtOnce(Kind.Policy policy, String column) {
        Kind<Wall> walls = Kinds.WALL;
        return new Kind<>("wall", Wall.class, walls.table(), List.of(), policy, walls.campaignColumn(),
                walls.groupColumn(), walls.idOf(), walls.scopeOf(), walls.groupOf(), walls.toStored(),
                walls.toEntity(), Set.of(column));
    }
}
