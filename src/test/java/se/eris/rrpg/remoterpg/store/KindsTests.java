package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.domain.Combat;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.HitLocation;
import se.eris.rrpg.remoterpg.domain.HitLocationTable;
import se.eris.rrpg.remoterpg.domain.HitRoll;
import se.eris.rrpg.remoterpg.domain.MapRules;
import se.eris.rrpg.remoterpg.domain.PlacementArea;
import se.eris.rrpg.remoterpg.domain.RollRange;
import se.eris.rrpg.remoterpg.domain.SquareScale;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
import se.eris.rrpg.remoterpg.domain.TravelRules;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.dto.HitLocationDto.Box;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode;
import se.eris.rrpg.remoterpg.store.Rows.GameMapRow;
import se.eris.rrpg.remoterpg.store.Rows.HitLocationRow;
import se.eris.rrpg.remoterpg.store.Rows.HitLocationTableRow;

import java.lang.reflect.Constructor;
import java.lang.reflect.RecordComponent;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Function;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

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
                    null, null, null)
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
    void ofACampaignOnlyTheTimeThatMovesAndThePauseWait_andThePauseNotForLong() {
        GameSession session = new GameSession("Campaign", "JOIN1");
        session.setTime(session.getTime().withKept(true).withNow(60L));
        Stored before = Kinds.GAME_SESSION.toStored().apply(session);
        session.setTime(session.getTime().withNow(3_600L).withWaiting(UUID.randomUUID(), 60));
        Stored played = Kinds.GAME_SESSION.toStored().apply(session);

        assertThat(Kinds.GAME_SESSION.atOnce(null, before)).as("made").isTrue();
        assertThat(Kinds.GAME_SESSION.atOnce(before, null)).as("deleted").isTrue();
        assertThat(Kinds.GAME_SESSION.atOnce(before, played)).as("the time moved").isFalse();
        assertThat(Kinds.GAME_SESSION.soon(before, played)).isFalse();

        session.setRules(session.getRules().withPlayersFrozen(true));
        Stored paused = Kinds.GAME_SESSION.toStored().apply(session);
        assertThat(Kinds.GAME_SESSION.atOnce(played, paused)).as("paused").isFalse();
        assertThat(Kinds.GAME_SESSION.soon(played, paused)).isTrue();
        assertThat(Kinds.GAME_SESSION.soon(paused, played)).as("and going on").isTrue();
        session.setRules(session.getRules().withPlayersFrozen(false).withPlayersDraw(false));
        assertThat(Kinds.GAME_SESSION.atOnce(paused, Kinds.GAME_SESSION.toStored().apply(session)))
                .as("another rule with it").isTrue();
        assertThat(Kinds.GAME_SESSION.soon(null, paused)).as("made: written at once").isFalse();
    }

    /** What decides who may do or see what is not lost by a crash, nor is what the database checks or finds rows by. */
    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = {"name", "joinCode", "owner", "trash", "players may draw",
            "players see the time", "time kept", "sheet layout"})
    void anythingElseOfACampaignIsWrittenAtOnce(String changed) {
        GameSession session = new GameSession("Campaign", "JOIN1");
        Stored before = Kinds.GAME_SESSION.toStored().apply(session);
        switch (changed) {
            case "name" -> session.setName("Renamed");
            case "joinCode" -> session.setJoinCode("JOIN2");
            case "owner" -> session.setOwnerUserId(UUID.randomUUID());
            case "trash" -> session.setTrashedAt(Instant.parse("2026-12-24T10:00:00Z"));
            case "players may draw" -> session.setRules(session.getRules().withPlayersDraw(false));
            case "players see the time" -> session.setTime(session.getTime().withPlayersSee(false));
            case "time kept" -> session.setTime(session.getTime().withKept(true));
            default -> session.setSheetLayout(SheetLayoutNode.part("hp", "hp"));
        }

        assertThat(Kinds.GAME_SESSION.atOnce(before, Kinds.GAME_SESSION.toStored().apply(session))).isTrue();
    }

    @Test
    void ofAMapOnlyTheTurnsTheFightAndWhetherThePlayersSeeItWait_andTheLastNotForLong() {
        GameMap map = new GameMap(campaign, "Map", 0, true);
        Stored before = Kinds.GAME_MAP.toStored().apply(map);
        map.setTurnsEnabled(true); // as the first fight on it does
        map.setTurn(7);
        map.setCombat(new Combat());
        Stored played = Kinds.GAME_MAP.toStored().apply(map);

        assertThat(Kinds.GAME_MAP.atOnce(null, before)).isTrue();
        assertThat(Kinds.GAME_MAP.atOnce(before, null)).isTrue();
        assertThat(Kinds.GAME_MAP.atOnce(before, played)).isFalse();
        assertThat(Kinds.GAME_MAP.soon(before, played)).isFalse();
        GameMap hidden = Kinds.GAME_MAP.toEntity().apply(played);
        hidden.setRevealed(false);
        assertThat(Kinds.GAME_MAP.atOnce(played, Kinds.GAME_MAP.toStored().apply(hidden))).isFalse();
        assertThat(Kinds.GAME_MAP.soon(played, Kinds.GAME_MAP.toStored().apply(hidden))).isTrue();
        assertThat(Kinds.GAME_MAP.soon(Kinds.GAME_MAP.toStored().apply(hidden), played)).isTrue();
        for (Consumer<GameMap> setting : List.<Consumer<GameMap>>of(
                m -> m.setFogEnabled(true), m -> m.setName("Renamed"), m -> m.setStateTurnsGmOnly(false))) {
            GameMap changed = Kinds.GAME_MAP.toEntity().apply(played);
            setting.accept(changed);
            assertThat(Kinds.GAME_MAP.atOnce(played, Kinds.GAME_MAP.toStored().apply(changed))).isTrue();
        }
    }

    /** Also of an option that is added later. */
    @Test
    @SuppressWarnings("unchecked")
    void ofAMapsOptionsOnlyWhetherTurnsAreCountedWaits() throws ReflectiveOperationException {
        GameMap map = new GameMap(campaign, "Map", 0, true);
        Stored before = Kinds.GAME_MAP.toStored().apply(map);
        RecordComponent[] options = MapRules.class.getRecordComponents();
        Constructor<MapRules> rules = MapRules.class.getDeclaredConstructor(Arrays.stream(options)
                .map(RecordComponent::getType).toArray(Class<?>[]::new));
        List<String> waits = new ArrayList<>();
        for (int changed = 0; changed < options.length; changed++) {
            Object[] values = new Object[options.length];
            for (int i = 0; i < options.length; i++) {
                Object is = options[i].getAccessor().invoke(MapRules.of(map));
                values[i] = i == changed ? another(options[i].getType(), is) : is;
            }
            Stored now = Stored.of(((RowTable<Rows.GameMapRow>) Kinds.GAME_MAP.table()).with(
                    (Rows.GameMapRow) before.row(), "rules", JsonColumn.MAP_RULES.write(rules.newInstance(values))));
            assertThat(now).as(options[changed].getName()).isNotEqualTo(before);
            if (!Kinds.GAME_MAP.atOnce(before, now)) {
                waits.add(options[changed].getName());
            }
        }

        assertThat(waits).containsExactly("turnsEnabled");
    }

    /** Another value of an option than it has. */
    private static Object another(Class<?> type, Object value) {
        if (type.isEnum()) {
            return Arrays.stream(type.getEnumConstants()).filter(one -> one != value).findFirst().orElseThrow();
        }
        return Map.of(Boolean.class, Boolean.FALSE.equals(value), Double.class, 0.123, Integer.class, 17,
                String.class, "#010203", PlacementArea.class, new PlacementArea(1, 2, 3, 4),
                SquareScale.class, new SquareScale(3.0, "ft"), TravelRules.class, new TravelRules(3, null, null)).get(type);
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
    void aKindWrittenPartlyAtOnce_andNoOther_tellsWhatOfItMayWait() {
        assertThatThrownBy(() -> walls(Kind.Policy.DELAYED, row -> row))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("STRUCTURE");
        assertThatThrownBy(() -> walls(Kind.Policy.STRUCTURE, null))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("STRUCTURE");
        assertThat(Kinds.WALL.soon(Kinds.WALL.toStored().apply(new Wall()), Kinds.WALL.toStored().apply(new Wall())))
                .isFalse();
        assertThat(walls(Kind.Policy.STRUCTURE, row -> row).settled()).isNotNull();
    }

    private static Kind<Wall> walls(Kind.Policy policy, Function<Record, Object> settled) {
        Kind<Wall> walls = Kinds.WALL;
        return new Kind<>("wall", Wall.class, walls.table(), List.of(), policy, walls.campaignColumn(),
                walls.groupColumn(), walls.idOf(), walls.scopeOf(), walls.groupOf(), walls.toStored(),
                walls.toEntity(), settled, settled);
    }
}
