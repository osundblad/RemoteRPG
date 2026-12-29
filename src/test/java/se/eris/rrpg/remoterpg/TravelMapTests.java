package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.MapKind;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TravelGrid;
import se.eris.rrpg.remoterpg.domain.TravelMap;
import se.eris.rrpg.remoterpg.domain.TravelRules;
import se.eris.rrpg.remoterpg.domain.TravelTerrain;
import se.eris.rrpg.remoterpg.domain.TravelVegetation;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.TemplateCommand;
import se.eris.rrpg.remoterpg.dto.PingCommand;
import se.eris.rrpg.remoterpg.dto.MeasureCommand;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.ExploreHexesCommand;
import se.eris.rrpg.remoterpg.dto.FloorCommand;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MapGridCommand;
import se.eris.rrpg.remoterpg.dto.NewTravelMap;
import se.eris.rrpg.remoterpg.dto.RenameMapCommand;
import se.eris.rrpg.remoterpg.dto.ResizeMapCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.TemplateShape;
import se.eris.rrpg.remoterpg.dto.TravelDto;
import se.eris.rrpg.remoterpg.dto.TravelHexes;
import se.eris.rrpg.remoterpg.dto.TurnsCommand;
import se.eris.rrpg.remoterpg.repository.TravelMapRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CombatTracker;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.FloorCommands;
import se.eris.rrpg.remoterpg.service.MapFileService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TravelMaps;
import se.eris.rrpg.remoterpg.service.TurnTracker;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * A travel map: a land of hexes the GM paints, of which the players know the hexes they have explored. Nothing of the
 * other maps (tokens, walls, fog) can be put on it.
 */
@ApplicationTest
class TravelMapTests {

    private static final int COLUMNS = 8;
    private static final int ROWS = 6;
    private static final GridShape SHAPE = GridShape.HEX_FLAT;
    private static final TravelGrid GRID = new TravelGrid(SHAPE, COLUMNS, ROWS);
    /** A hex in the middle of the map, with all its neighbors. */
    private static final int MIDDLE = 2 * COLUMNS + 3;

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    MapService maps;
    @Autowired
    TravelMaps travelMaps;
    @Autowired
    TravelMapRepository lands;
    @Autowired
    TransactionTemplate transactions;
    @Autowired
    PlayerFilter filter;
    @Autowired
    MapFileService mapFiles;
    @Autowired
    ArchiveService archives;
    @Autowired
    TokenCommands tokens;
    @Autowired
    WallCommands walls;
    @Autowired
    DrawingCommands drawings;
    @Autowired
    FloorCommands floors;
    @Autowired
    NoteCommands notes;
    @Autowired
    ObjectCommands objects;
    @Autowired
    TurnTracker turns;
    @Autowired
    CombatTracker combats;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID boardId;
    UUID travelId;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Travel", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        player = campaign.player();
        boardId = campaign.mapId();
        travelId = add(COLUMNS, ROWS, SHAPE).mapId();
    }

    @Test
    void aNewTravelMapIsAllOneTerrain_hiddenFromThePlayers() {
        BoardEvent added = add(30, 20, GridShape.HEX_POINTY);

        assertThat(added.type()).isEqualTo(EventType.MAP_ADDED);
        assertThat(added.map().kind()).isEqualTo(MapKind.TRAVEL);
        assertThat(added.map().gridShape()).isEqualTo(GridShape.HEX_POINTY);
        assertThat(added.map().worldWidth()).isEqualTo(2135); // 30 hexes, and the half every second row lies on
        assertThat(filter.forPlayers(added)).isNull();
        TravelDto land = map(gm, added.mapId()).travel();
        assertThat(land.columns()).isEqualTo(30);
        assertThat(land.rows()).isEqualTo(20);
        assertThat(land.terrain()).hasSize(600).containsOnly(TravelTerrain.PLAIN.code());
        assertThat(land.vegetation()).hasSize(600).containsOnly(TravelVegetation.NONE.code());
        assertThat(added.travel().terrain()).isEqualTo(land.terrain());
        assertThat(TravelMap.altitudeAt(land.altitude(), 599)).isEqualTo(TravelMap.USUAL_ALTITUDE);
        assertThat(board(snapshots, player, sessionId).maps()).extracting(MapBoardDto::id).containsExactly(boardId);
        assertThat(map(gm, boardId).kind()).isEqualTo(MapKind.BOARD);
        assertThat(map(gm, boardId).travel()).isNull();
    }

    @ParameterizedTest
    @CsvSource({"4, 20, HEX_FLAT, 5 to 100", "20, 101, HEX_FLAT, 5 to 100", "20, 20, SQUARES, made of hexes",
            "20, 20, , needs its hexes' shape"})
    void aTravelMapHasASizeAndHexes(int columns, int rows, GridShape shape, String why) {
        refused(() -> add(columns, rows, shape), HttpStatus.BAD_REQUEST, why);
        assertThat(board(snapshots, gm, sessionId).maps()).hasSize(2);
    }

    @Test
    void theBytesOfTheLandStayWhatTheyAreStoredAs() {
        assertThat(TravelTerrain.values()).extracting(TravelTerrain::code).containsExactly((byte) 1, (byte) 2, (byte) 3,
                (byte) 4, (byte) 5, (byte) 6, (byte) 7, (byte) 8);
        assertThat(TravelTerrain.of((byte) 7)).isEqualTo(TravelTerrain.SHALLOWS);
        assertThat(TravelTerrain.of((byte) 8)).isEqualTo(TravelTerrain.ARCHIPELAGO);
        assertThat(TravelVegetation.REEF.code()).isEqualTo((byte) 10);

        paint(new TravelHexes(List.of(3), bytes(TravelTerrain.ARCHIPELAGO.code()), bytes(TravelVegetation.REEF.code()),
                null, null, null, null));
        assertThat(map(gm, travelId).travel().terrain()[3]).isEqualTo((byte) 8);
        assertThat(map(gm, travelId).travel().vegetation()[3]).isEqualTo((byte) 10);
    }

    @Test
    void theGmPaintsTheLayersGiven_andLeavesTheOthers() {
        paint(new TravelHexes(List.of(0, 5), bytes(TravelTerrain.HILLS.code(), TravelTerrain.SEA.code()),
                bytes(TravelVegetation.FOREST.code(), TravelVegetation.NONE.code()), null, null, null, null));
        BoardEvent event = paint(new TravelHexes(List.of(5, 0), null, null, altitudes(-20, 750), null, null, null));

        TravelDto land = map(gm, travelId).travel();
        assertThat(land.terrain()[0]).isEqualTo(TravelTerrain.HILLS.code());
        assertThat(land.vegetation()[0]).isEqualTo(TravelVegetation.FOREST.code());
        assertThat(TravelMap.altitudeAt(land.altitude(), 0)).isEqualTo((short) 750);
        assertThat(TravelMap.altitudeAt(land.altitude(), 5)).isEqualTo((short) -20);
        assertThat(land.terrain()[1]).isEqualTo(TravelTerrain.PLAIN.code());
        assertThat(event.type()).isEqualTo(EventType.TRAVEL_CHANGED);
        assertThat(event.travelChange().hexes().hexes()).containsExactly(5, 0);
        assertThat(event.travelChange().hexes().terrain()).isNull();
    }

    @Test
    void riversAndRoadsThatWouldLeadOffTheMapAreLeftOut() {
        int last = GRID.size() - 1;
        BoardEvent event = paint(lines(last, 0b111111));

        assertThat(event.travelChange().hexes().lines()).containsExactly(0);
        paint(lines(MIDDLE, 0b111111));
        assertThat(map(gm, travelId).travel().lines()[MIDDLE]).isEqualTo((byte) 0b111111);
        assertThat(map(gm, travelId).travel().lines()[last]).isZero();
    }

    @Test
    void whatCannotBePaintedIsRefused_andChangesNothing() {
        byte[] plain = bytes(TravelTerrain.PLAIN.code());
        badPaint(new TravelHexes(null, plain, null, null, null, null, null), "Which hexes");
        badPaint(new TravelHexes(List.of(), new byte[0], null, null, null, null, null), "Which hexes");
        badPaint(new TravelHexes(List.of(GRID.size()), plain, null, null, null, null, null), "not on the map");
        badPaint(new TravelHexes(List.of(-1), plain, null, null, null, null, null), "not on the map");
        badPaint(new TravelHexes(List.of(1, 1), bytes(1, 1), null, null, null, null, null), "given twice");
        badPaint(new TravelHexes(List.of(1, 2), plain, null, null, null, null, null), "do not match");
        badPaint(new TravelHexes(List.of(1), null, null, plain, null, null, null), "do not match");
        badPaint(new TravelHexes(List.of(1), bytes(0), null, null, null, null, null), "Unknown terrain");
        badPaint(new TravelHexes(List.of(1), bytes(TravelTerrain.values().length + 1), null, null, null, null, null), "Unknown terrain");
        badPaint(new TravelHexes(List.of(1), null, bytes(TravelVegetation.values().length), null, null, null, null), "Unknown vegetation");
        badPaint(new TravelHexes(List.of(1), null, null, altitudes(12_001), null, null, null), "above or below the sea");
        refused(() -> travelMaps.paint(player, sessionId, travelId, new TravelHexes(List.of(1), plain, null, null, null, null, null)),
                HttpStatus.FORBIDDEN, "Only the game master");
        refused(() -> travelMaps.paint(gm, sessionId, boardId, new TravelHexes(List.of(1), plain, null, null, null, null, null)),
                HttpStatus.BAD_REQUEST, "only be done on a travel map");

        assertThat(map(gm, travelId).travel().terrain()).containsOnly(TravelTerrain.PLAIN.code());
    }

    @Test
    void whoSeesTheMapPointsAndMeasuresOnIt_butPlacesNoTemplate() {
        PingCommand ping = new PingCommand(100, 100, false);
        MeasureCommand measure = new MeasureCommand(35.0, 35.0, 245.0, 105.0, true, true, null, null);
        refused(() -> drawings.ping(player, sessionId, travelId, ping), HttpStatus.NOT_FOUND, "Map not found");
        refused(() -> drawings.measure(player, sessionId, travelId, measure), HttpStatus.NOT_FOUND, "Map not found");
        show();

        assertThat(drawings.ping(player, sessionId, travelId, ping).type()).isEqualTo(EventType.PING);
        assertThat(drawings.measure(player, sessionId, travelId, measure).type()).isEqualTo(EventType.MEASURED);
        refused(() -> drawings.template(gm, sessionId, travelId, new TemplateCommand(TemplateShape.CIRCLE, 35.0, 35.0,
                        null, null, 105.0, 35.0, 2.0, true, true, null, null)),
                HttpStatus.BAD_REQUEST, "cannot be done on a travel map");
    }

    @Test
    void thePlayersKnowTheHexesTheyHaveExplored_andNothingOfTheOthers() {
        paint(new TravelHexes(IntStream.range(0, GRID.size()).boxed().toList(),
                filled(GRID.size(), TravelTerrain.MOUNTAINS.code()), filled(GRID.size(), TravelVegetation.ICE.code()),
                null, null, null, null));
        paint(new TravelHexes(List.of(MIDDLE, MIDDLE + 1), null, null, altitudes(2000, 2500), null, null, null));
        explore(MIDDLE);
        show();

        TravelDto known = map(player, travelId).travel();
        for (int hex = 0; hex < GRID.size(); hex++) {
            assertThat(known.terrain()[hex]).as("hex %s", hex)
                    .isEqualTo(hex == MIDDLE ? TravelTerrain.MOUNTAINS.code() : 0);
            assertThat(known.vegetation()[hex]).isEqualTo(hex == MIDDLE ? TravelVegetation.ICE.code() : 0);
            assertThat(TravelMap.altitudeAt(known.altitude(), hex))
                    .isEqualTo(hex == MIDDLE ? 2000 : TravelMap.USUAL_ALTITUDE);
        }
        assertThat(board(snapshots, gm, sessionId, true).maps().getLast().travel().terrain())
                .as("the GM's player view").isEqualTo(known.terrain());
    }

    @Test
    void ofAnUnexploredHexThePlayersKnowTheRiversAndRoadsItSharesWithAnExploredOne() {
        int neighbor = IntStream.range(0, GRID.size()).filter(hex -> GRID.next(hex, 1) == MIDDLE).findFirst()
                .orElseThrow();
        paint(lines(neighbor, 0b111111));
        explore(MIDDLE);
        show();

        assertThat(map(player, travelId).travel().lines()[neighbor]).isEqualTo((byte) 0b010010);
        assertThat(map(gm, travelId).travel().lines()[neighbor]).isEqualTo((byte) 0b111111);
    }

    @Test
    void thePlayersHearOfPaintOnlyWhenWhatTheyKnowChanges() {
        explore(MIDDLE);
        TravelHexes hills = new TravelHexes(List.of(0, MIDDLE), bytes(4, 4), null, altitudes(900, 901), null, null, null);
        assertThat(filter.forPlayers(paint(hills))).as("the map is hidden").isNull();
        show();

        assertThat(filter.forPlayers(paint(new TravelHexes(List.of(0, 1), bytes(1, 1), null, null, null, null, null))))
                .as("unexplored hexes").isNull();
        assertThat(filter.forPlayers(paint(hills))).as("nothing new where they have been").isNull();
        BoardEvent heard = filter.forPlayers(paint(new TravelHexes(List.of(0, MIDDLE), bytes(5, 5), null, null, null, null, null)));
        assertThat(heard.travelChange().hexes().hexes()).containsExactly(MIDDLE);
        assertThat(heard.travelChange().hexes().terrain()).containsExactly(5);
        assertThat(TravelMap.altitudeAt(heard.travelChange().hexes().altitude(), 0)).isEqualTo((short) 901);
    }

    @Test
    void whatIsForTheOtherMapsIsRefused() {
        Map<String, Consumer<UUID>> commands = Map.ofEntries(
                Map.entry("token", map -> tokens.addToken(gm, sessionId, map, new AddTokenCommand(TokenType.PC, "Hero",
                        null, 100, 100, "#ffffff", null, null, null, null))),
                Map.entry("grid", map -> tokens.setGridShape(gm, sessionId, map,
                        new MapGridCommand(GridShape.SQUARES, null))),
                Map.entry("wall", map -> walls.addWall(gm, sessionId, map, new AddWallCommand(0, 0, 70, 0,
                        WallKind.WALL, "#ffffff", null, null, null))),
                Map.entry("drawing", map -> drawings.addStroke(gm, sessionId, map, new AddStrokeCommand("#ffffff", 2,
                        List.of(0.0, 0.0, 9.0, 9.0), false, null))),
                Map.entry("floor", map -> floors.addFloor(gm, sessionId, map, new FloorCommand(null, "Floor",
                        List.of(0.0, 0.0, 70.0, 0.0, 70.0, 70.0), null, 1, 0, 0, 0, 0, 1))),
                Map.entry("note", map -> notes.addNote(gm, sessionId, map, new AddNoteCommand(null, "Note", 1, 1))),
                Map.entry("object", map -> objects.addObject(gm, sessionId, map, new AddObjectCommand("Table", null, 70,
                        70, 70, 70, false, "#ffffff", null))),
                Map.entry("fog", map -> maps.updateFogSettings(gm, sessionId, map, new FogSettings(true, true))),
                Map.entry("size", map -> maps.resizeMap(gm, sessionId, map, new ResizeMapCommand(0, 0, 70, 70))),
                Map.entry("turns", map -> turns.setTurnsEnabled(gm, sessionId, map, new TurnsCommand(true))),
                Map.entry("fight", map -> combats.start(gm, sessionId, map, new CombatEntriesCommand(List.of()))));
        commands.forEach((what, command) -> refused(() -> command.accept(travelId), HttpStatus.BAD_REQUEST,
                "cannot be done on a travel map"));
        show();
        refused(() -> tokens.addToken(player, sessionId, travelId, new AddTokenCommand(TokenType.PC, "Hero", null, 100,
                100, "#ffffff", null, null, null, null)), HttpStatus.BAD_REQUEST, "cannot be done on a travel map");
    }

    @Test
    void aHiddenTravelMapDoesNotExistForAPlayer() {
        refused(() -> tokens.addToken(player, sessionId, travelId, new AddTokenCommand(TokenType.PC, "Hero", null, 100,
                100, "#ffffff", null, null, null, null)), HttpStatus.NOT_FOUND, "Map not found");
    }

    @Test
    void itIsRenamedAndDeletedAsAnyMap() {
        assertThat(maps.renameMap(gm, sessionId, travelId, new RenameMapCommand("The North")).map().name())
                .isEqualTo("The North");
        maps.removeMap(gm, sessionId, travelId);

        assertThat(board(snapshots, gm, sessionId).maps()).extracting(MapBoardDto::id).containsExactly(boardId);
        assertThat(transactions.<Boolean>execute(_ -> lands.findById(travelId).isPresent())).isFalse();
    }

    @Test
    void whatTheMapWasMadeOfIsKept_whateverTheGmChoosesOrPaints_andThePlayersAreNotTold() throws IOException {
        UUID sea = maps.addMap(gm, sessionId, new AddMapCommand("The Sound",
                new NewTravelMap(COLUMNS, ROWS, SHAPE, TravelTerrain.SEA, null))).mapId();
        assertThat(map(gm, sea).travel().rules().base()).isEqualTo(TravelTerrain.SEA);

        travelMaps.setRules(gm, sessionId, sea, new TravelRules(2, null, null, TravelTerrain.PEAKS));

        assertThat(map(gm, sea).travel().rules().exploredAround()).isEqualTo(2);
        assertThat(map(gm, sea).travel().rules().base()).isEqualTo(TravelTerrain.SEA);
        maps.setRevealed(gm, sessionId, sea, new RevealMapCommand(true));
        assertThat(map(player, sea).travel().rules()).isNull();
        ByteArrayOutputStream file = new ByteArrayOutputStream();
        mapFiles.export(gm, sessionId, sea, true, true, file);
        UUID copy = mapFiles.importMap(gm, sessionId, new ByteArrayInputStream(file.toByteArray())).mapId();
        assertThat(map(gm, copy).travel().rules().base()).isEqualTo(TravelTerrain.SEA);
    }

    @Test
    void aMapFileHasTheLand_notWhatWasExplored() throws IOException {
        paintSome();
        explore(MIDDLE);
        ByteArrayOutputStream file = new ByteArrayOutputStream();
        mapFiles.export(gm, sessionId, travelId, true, true, file);

        UUID copyId = mapFiles.importMap(gm, sessionId, new ByteArrayInputStream(file.toByteArray())).mapId();

        MapBoardDto copy = map(gm, copyId);
        assertThat(copy.kind()).isEqualTo(MapKind.TRAVEL);
        assertThat(copy.gridShape()).isEqualTo(SHAPE);
        assertSameLand(copy.travel(), map(gm, travelId).travel());
        assertThat(copy.travel().explored()).containsOnly(0);
    }

    @Test
    void aCampaignFileHasTheLandAndWhatWasExplored() throws IOException {
        paintSome();
        explore(MIDDLE);
        ByteArrayOutputStream file = new ByteArrayOutputStream();
        archives.export(sessionId, file);

        var imported = archives.importArchive(new ByteArrayInputStream(file.toByteArray()), "GM", null);

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), gm.role());
        TravelDto copy = board(snapshots, newGm, imported.sessionId()).maps().getLast().travel();
        TravelDto land = map(gm, travelId).travel();
        assertSameLand(copy, land);
        assertThat(copy.explored()).isEqualTo(land.explored());
    }

    private void paintSome() {
        paint(new TravelHexes(List.of(0, MIDDLE), bytes(5, 4), bytes(1, 3), altitudes(1700, 300), bytes(0, 0b1001), null, null));
    }

    private static void assertSameLand(TravelDto copy, TravelDto land) {
        assertThat(copy.columns()).isEqualTo(land.columns());
        assertThat(copy.rows()).isEqualTo(land.rows());
        assertThat(copy.terrain()).isEqualTo(land.terrain());
        assertThat(copy.vegetation()).isEqualTo(land.vegetation());
        assertThat(copy.altitude()).isEqualTo(land.altitude());
        assertThat(copy.lines()).isEqualTo(land.lines());
    }

    private BoardEvent add(int columns, int rows, GridShape shape) {
        return maps.addMap(gm, sessionId, new AddMapCommand("The March",
                new NewTravelMap(columns, rows, shape, TravelTerrain.PLAIN, null)));
    }

    private BoardEvent paint(TravelHexes hexes) {
        return travelMaps.paint(gm, sessionId, travelId, hexes);
    }

    private void badPaint(TravelHexes hexes, String why) {
        refused(() -> paint(hexes), HttpStatus.BAD_REQUEST, why);
    }

    private void show() {
        maps.setRevealed(gm, sessionId, travelId, new RevealMapCommand(true));
    }

    private void explore(int hex) {
        travelMaps.explore(gm, sessionId, travelId, new ExploreHexesCommand(List.of(hex), true));
    }

    private MapBoardDto map(ParticipantPrincipal actor, UUID mapId) {
        return board(snapshots, actor, sessionId).maps().stream().filter(map -> map.id().equals(mapId)).findFirst()
                .orElseThrow();
    }

    private static TravelHexes lines(int hex, int lines) {
        return new TravelHexes(List.of(hex), null, null, null, bytes(lines), null, null);
    }

    private static byte[] bytes(int... values) {
        byte[] bytes = new byte[values.length];
        for (int i = 0; i < values.length; i++) {
            bytes[i] = (byte) values[i];
        }
        return bytes;
    }

    private static byte[] filled(int count, byte value) {
        byte[] bytes = new byte[count];
        Arrays.fill(bytes, value);
        return bytes;
    }

    private static byte[] altitudes(int... meters) {
        byte[] bytes = new byte[2 * meters.length];
        for (int i = 0; i < meters.length; i++) {
            TravelMap.putAltitude(bytes, i, (short) meters[i]);
        }
        return bytes;
    }
}
