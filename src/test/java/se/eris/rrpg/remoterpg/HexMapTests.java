package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.BoardPoint;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.Hexes;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CopyTokensCommand;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MapGridCommand;
import se.eris.rrpg.remoterpg.dto.MapTokenSnapCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * A map's grid is squares until the GM makes it hexes (flat or pointy top). On a hex map with Grid placement tokens
 * land in the middle of a hex, or one of even size where three hexes meet; when the GM changes the grid, the PCs and
 * NPCs move into the new one, and the GM's Undo puts them back where they were.
 */
@ApplicationTest
class HexMapTests {

    private static final GridShape HEX = GridShape.HEX_FLAT;
    /** How far from the board's origin anything may be placed (BoardValidation's limit). */
    private static final double MAX_COORDINATE = 100_000;

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    MapService maps;
    @Autowired
    PlayerFilter filter;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Hexes", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        player = campaign.player();
    }

    @Test
    void aMapHasSquaresUntilTheGmMakesItHexes_andOnlyTheGmMay() {
        assertThat(map(gm).gridShape()).isEqualTo(GridShape.SQUARES);

        List<BoardEvent> events = grid(HEX);

        assertThat(events).extracting(BoardEvent::type).containsExactly(EventType.MAP_UPDATED);
        assertThat(events.getLast().map().gridShape()).isEqualTo(HEX);
        assertThat(map(player).gridShape()).isEqualTo(HEX);
        refused(() -> tokenCommands.setGridShape(player, sessionId, mapId, new MapGridCommand(GridShape.SQUARES, null)),
                HttpStatus.FORBIDDEN, "Only the game master can do that");
        refused(() -> tokenCommands.setGridShape(gm, sessionId, mapId, new MapGridCommand(null, null)),
                HttpStatus.BAD_REQUEST, "The grid's shape is required");
        refused(() -> tokenCommands.setGridShape(gm, sessionId, mapId, null), HttpStatus.BAD_REQUEST,
                "The grid's shape is required");
    }

    @Test
    void onAHexMapWithGridPlacementTokensLandInTheMiddleOfAHex_orWhereThreeMeet() {
        placement(TokenSnap.GRID);
        grid(HEX);

        TokenDto hero = add(TokenType.PC, "Hero", 100, 100, 1);
        TokenDto ogre = add(TokenType.NPC, "Ogre", 300, 300, 2);

        assertThat(point(hero)).isEqualTo(Hexes.centre(HEX, Hexes.at(HEX, 100, 100)));
        assertThat(point(ogre)).isEqualTo(Hexes.nearestCorner(HEX, 300, 300));
        TokenDto moved = tokenCommands.moveToken(gm, sessionId, mapId,
                new MoveTokenCommand(hero.id(), 250, 120, null, true)).token();
        assertThat(point(moved)).isEqualTo(Hexes.centre(HEX, Hexes.at(HEX, 250, 120)));
    }

    @Test
    void onAHexMapAResizedTokenKeepsItsCentre_landingOnTheGrid() {
        placement(TokenSnap.GRID);
        grid(HEX);
        TokenDto hero = add(TokenType.PC, "Hero", 100, 100, 1);

        TokenDto big = tokenCommands.updateToken(gm, sessionId, mapId,
                new UpdateTokenCommand(hero.id(), "Hero", "#ff0000", null, 3.0)).token();
        TokenDto bigger = tokenCommands.updateToken(gm, sessionId, mapId,
                new UpdateTokenCommand(hero.id(), "Hero", "#ff0000", null, 2.0)).token();

        assertThat(point(big)).isEqualTo(point(hero));
        assertThat(point(bigger)).isEqualTo(Hexes.nearestCorner(HEX, hero.x(), hero.y()));
    }

    @Test
    void changingTheGridUnderGridPlacementMovesThePcsAndNpcsIntoIt_theirChangesBeforeTheMaps() {
        placement(TokenSnap.GRID);
        // Square middles well inside a hex each (one on the edge between two would land as rounding has it).
        TokenDto hero = add(TokenType.PC, "Hero", 35, 35, 1);
        TokenDto goblin = add(TokenType.NPC, "Goblin", 175, 175, 1);

        List<BoardEvent> events = grid(HEX);

        assertThat(events).extracting(BoardEvent::type)
                .containsExactly(EventType.TOKEN_UPDATED, EventType.TOKEN_UPDATED, EventType.MAP_UPDATED);
        Map<UUID, BoardPoint> now = positions();
        assertThat(now.get(hero.id())).isEqualTo(Hexes.centre(HEX, new Hexes.Hex(0, 0)));
        assertThat(now.get(goblin.id())).isEqualTo(Hexes.centre(HEX, new Hexes.Hex(1, 2)));

        List<BoardEvent> back = grid(GridShape.SQUARES);

        assertThat(back.getLast().type()).isEqualTo(EventType.MAP_UPDATED);
        assertThat(positions().get(hero.id())).isEqualTo(new BoardPoint(35, 35));
    }

    @Test
    void anNpcHiddenFromThePlayersNeverPushesAPcAside_soWhereThePcLandsTellsThemNothingOfIt() {
        placement(TokenSnap.GRID);
        GridShape pointy = GridShape.HEX_POINTY;
        // Both would land in the same hex; the NPC, higher up, would have it first if they settled together.
        TokenDto hidden = add(TokenType.NPC, "Lurker", 35, 245, 1);
        TokenDto hero = add(TokenType.PC, "Hero", 35, 315, 1);
        BoardPoint heroAlone = Hexes.centre(pointy, Hexes.at(pointy, 35, 315));

        grid(pointy);

        Map<UUID, BoardPoint> now = positions();
        assertThat(now.get(hero.id())).isEqualTo(heroAlone);
        assertThat(now.get(hidden.id())).isNotEqualTo(heroAlone);
    }

    @Test
    void ofNpcsHiddenFromThePlayersAGridChangeTellsThemNothing_norDoesItsUndo() {
        placement(TokenSnap.GRID);
        TokenDto hero = add(TokenType.PC, "Hero", 35, 35, 1);
        TokenDto goblin = add(TokenType.NPC, "Goblin", 175, 175, 1);
        tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(goblin.id(), true));
        List<UUID> hidden = List.of(add(TokenType.NPC, "Lurker", 315, 315, 1).id(),
                add(TokenType.NPC, "Ogre", 455, 175, 2).id());

        List<BoardEvent> changed = forPlayers(grid(HEX));
        List<BoardEvent> undone = forPlayers(tokenCommands.setGridShape(gm, sessionId, mapId, new MapGridCommand(
                GridShape.SQUARES, List.of(new MapGridCommand.TokenPlace(hero.id(), 35, 35),
                new MapGridCommand.TokenPlace(hidden.getFirst(), 315, 315)))));

        assertThat(changed).extracting(BoardEvent::type)
                .containsExactly(EventType.TOKEN_UPDATED, EventType.TOKEN_UPDATED, EventType.MAP_UPDATED);
        assertThat(changed.subList(0, 2)).extracting(e -> e.token().id()).containsExactly(hero.id(), goblin.id());
        assertThat(undone).extracting(BoardEvent::type).containsExactly(EventType.TOKEN_UPDATED, EventType.MAP_UPDATED);
        assertThat(undone.getFirst().token().id()).isEqualTo(hero.id());
    }

    @Test
    void onSquaresABigTokenLandingAtTheEdgeOfTheCoordinatesStaysWithinThemToo() {
        placement(TokenSnap.GRID);
        TokenDto ogre = add(TokenType.NPC, "Ogre", 500, 500, 2);

        TokenDto moved = tokenCommands.moveToken(gm, sessionId, mapId,
                new MoveTokenCommand(ogre.id(), MAX_COORDINATE, -MAX_COORDINATE, null, true)).token();

        assertThat(point(moved)).isEqualTo(new BoardPoint(MAX_COORDINATE, -MAX_COORDINATE));
    }

    @Test
    void aTokenLandingOnAHexAtTheEdgeOfTheCoordinatesStaysWithinThem_soTheCampaignsDownloadImportsAgain() {
        placement(TokenSnap.GRID);
        grid(GridShape.HEX_POINTY);
        double edge = 99_999;
        TokenDto added = add(TokenType.NPC, "Edge", edge, edge, 1);
        TokenDto pc = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.PC, "Hero", null,
                500, 500, "#ff0000", player.participantId(), null, null, 1.0)).token();

        TokenDto moved = tokenCommands.moveToken(player, sessionId, mapId,
                new MoveTokenCommand(pc.id(), edge, edge, null, true)).token();
        UUID cave = maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id();
        TokenDto there = tokenCommands.addToken(gm, sessionId, cave, new AddTokenCommand(TokenType.NPC, "Bat", null,
                500, 500, "#ff0000", null, null, null, 1.0)).token();
        TokenDto copied = tokenCommands.copyTokens(gm, sessionId, mapId,
                new CopyTokensCommand(List.of(there.id()), edge, edge, null)).getFirst().token();

        assertThat(List.of(added, moved, copied)).allSatisfy(token -> {
            assertThat(Math.abs(token.x())).isLessThanOrEqualTo(MAX_COORDINATE);
            assertThat(Math.abs(token.y())).isLessThanOrEqualTo(MAX_COORDINATE);
        });
    }

    @Test
    void underFreePlacementNothingMoves_andTheSameShapeAgainMovesNothing() {
        TokenDto hero = add(TokenType.PC, "Hero", 101, 99, 1);

        assertThat(grid(HEX)).extracting(BoardEvent::type).containsExactly(EventType.MAP_UPDATED);
        placement(TokenSnap.GRID);
        assertThat(grid(HEX)).extracting(BoardEvent::type).containsExactly(EventType.MAP_UPDATED);

        assertThat(positions().get(hero.id())).isEqualTo(new BoardPoint(101, 99));
    }

    @Test
    void theGmsUndoPutsTheTokensBackExactlyWhereTheyWere_andNoOtherMoves() {
        placement(TokenSnap.GRID);
        TokenDto hero = add(TokenType.PC, "Hero", 105, 105, 1);
        TokenDto goblin = add(TokenType.NPC, "Goblin", 315, 315, 1);
        grid(HEX);
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(goblin.id(), 500, 500, null, true));
        BoardPoint goblinNow = positions().get(goblin.id());

        List<BoardEvent> undone = tokenCommands.setGridShape(gm, sessionId, mapId, new MapGridCommand(
                GridShape.SQUARES, List.of(new MapGridCommand.TokenPlace(hero.id(), 105, 105))));

        assertThat(undone).extracting(BoardEvent::type)
                .containsExactly(EventType.TOKEN_UPDATED, EventType.MAP_UPDATED);
        assertThat(map(gm).gridShape()).isEqualTo(GridShape.SQUARES);
        assertThat(positions()).containsEntry(hero.id(), new BoardPoint(105, 105))
                .containsEntry(goblin.id(), goblinNow);
    }

    @Test
    void anUndoNamingATokenOfAnotherMapOrNoneOrPlacingOneOffTheBoardIsRefused() {
        TokenDto hero = add(TokenType.PC, "Hero", 105, 105, 1);
        UUID other = UUID.randomUUID();

        refused(() -> restore(new MapGridCommand.TokenPlace(other, 0, 0)), HttpStatus.NOT_FOUND, "Token");
        refused(() -> restore(new MapGridCommand.TokenPlace(null, 0, 0)), HttpStatus.BAD_REQUEST,
                "Token id is required");
        refused(() -> restore(new MapGridCommand.TokenPlace(hero.id(), 1e9, 0)), HttpStatus.BAD_REQUEST,
                "Coordinate out of range");
        assertThat(map(gm).gridShape()).isEqualTo(GridShape.SQUARES);
    }

    /** What the players get of the events. */
    private List<BoardEvent> forPlayers(List<BoardEvent> events) {
        return events.stream().map(filter::forPlayers).filter(Objects::nonNull).toList();
    }

    private void restore(MapGridCommand.TokenPlace place) {
        tokenCommands.setGridShape(gm, sessionId, mapId, new MapGridCommand(HEX, List.of(place)));
    }

    private List<BoardEvent> grid(GridShape shape) {
        return tokenCommands.setGridShape(gm, sessionId, mapId, new MapGridCommand(shape, null));
    }

    private void placement(TokenSnap snap) {
        maps.setTokenSnap(gm, sessionId, mapId, new MapTokenSnapCommand(snap));
    }

    private TokenDto add(TokenType type, String label, double x, double y, double size) {
        return tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(type, label, null, x, y, "#ff0000",
                null, null, null, size)).token();
    }

    private Map<UUID, BoardPoint> positions() {
        return map(gm).tokens().stream().collect(Collectors.toMap(TokenDto::id, HexMapTests::point));
    }

    private static BoardPoint point(TokenDto token) {
        return new BoardPoint(token.x(), token.y());
    }

    private MapBoardDto map(ParticipantPrincipal who) {
        return board(snapshots, who, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
                .orElseThrow();
    }
}
