package se.eris.rrpg.remoterpg;

import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Stairs;
import se.eris.rrpg.remoterpg.domain.StairsWay;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.DuplicateObjectCommand;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.FogUpdate;
import se.eris.rrpg.remoterpg.dto.MakeStairsCommand;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.MapTokenSnapCommand;
import se.eris.rrpg.remoterpg.dto.MapWallsStopCommand;
import se.eris.rrpg.remoterpg.dto.MoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RemoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SettingsChange;
import se.eris.rrpg.remoterpg.dto.TakeStairsCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.UpdateObjectCommand;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.MapFileService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.ObjectImportService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.StairsCommands;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * Stairs that lead to the stairs with the same tag on the map: here a tower's ground floor to the left and its first
 * floor to the right, with a wall between them that stops the players' tokens.
 */
@ApplicationTest
class StairsTakenTests {

    private static final double GROUND = 350;
    private static final double FIRST = 1750;
    private static final double Y = 350;

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    BoardSettings settings;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    ObjectCommands objectCommands;
    @Autowired
    ObjectImportService imports;
    @Autowired
    StairsCommands stairsCommands;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    UndoService undo;
    @Autowired
    MapService maps;
    @Autowired
    MapFileService mapFiles;
    @Autowired
    FogService fog;
    @Autowired
    PlayerFilter filter;
    /** Every fog change published, the automatic recalculations' on their own thread too. */
    @Autowired
    FogChangeRecorder recorder;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;
    UUID pc;
    UUID foot;
    UUID top;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Tower", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        player = campaign.player();
        maps.setTokenSnap(gm, sessionId, mapId, new MapTokenSnapCommand(TokenSnap.FREE));
        maps.setWallsStopTokens(gm, sessionId, mapId, new MapWallsStopCommand(true, null));
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(1050, 0, 1050, 1400, WallKind.WALL));
        pc = pc("Vasana", GROUND, Y, player);
        foot = stairs("Foot", GROUND, true, "A", null);
        top = stairs("Top", FIRST, true, null, "a");
    }

    private UUID pc(String name, double x, double y, ParticipantPrincipal owner) {
        return tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.PC, name, null, x, y, "#ff0000",
                owner == null ? null : owner.participantId(), null)).token().id();
    }

    private UUID stairs(String name, double x, boolean shown, String up, String down) {
        UUID id = objectCommands.addObject(gm, sessionId, mapId,
                new AddObjectCommand(name, null, x, Y, 1, 1, false, null, null)).object().id();
        tag(id, name, shown, up, down);
        return id;
    }

    private static Stairs tags(String up, String down) {
        return new Stairs(up == null ? null : new Stairs.Way(up), down == null ? null : new Stairs.Way(down));
    }

    private List<BoardEvent> tag(UUID id, String name, boolean shown, String up, String down) {
        return update(id, name, shown, tags(up, down));
    }

    private List<BoardEvent> update(UUID id, String name, boolean shown, Stairs stairs) {
        return objectCommands.updateObject(gm, sessionId, mapId, new UpdateObjectCommand(id, name, null, 1, 1, false,
                shown, false, false, null, null, null, null, null, null, null, stairs));
    }

    private BoardEvent take(ParticipantPrincipal who, UUID token, UUID stairs, StairsWay way, UUID undoId) {
        return stairsCommands.take(who, sessionId, mapId, new TakeStairsCommand(token, stairs, way, undoId));
    }

    private MapBoardDto mapOf(ParticipantPrincipal who) {
        AwaitFog.done(fog);
        return board(snapshots, who, sessionId).maps().getFirst();
    }

    private TokenDto token(UUID id) {
        return mapOf(gm).tokens().stream().filter(t -> t.id().equals(id)).findFirst().orElseThrow();
    }

    private MapObjectDto object(ParticipantPrincipal who, UUID id) {
        return mapOf(who).objects().stream().filter(o -> o.id().equals(id)).findFirst().orElseThrow();
    }

    @Nested
    class Taking {

        @Test
        void aPlayersPcGoesUpPastTheWall_andDownAgain() {
            BoardEvent up = take(player, pc, foot, StairsWay.UP, null);

            assertThat(up.type()).isEqualTo(EventType.TOKEN_MOVED);
            assertThat(up.stairs().way()).isEqualTo(StairsWay.UP);
            assertThat(up.stairs().byParticipantId()).isEqualTo(player.participantId());
            assertThat(token(pc)).extracting(TokenDto::x, TokenDto::y).containsExactly(FIRST, Y);

            take(player, pc, top, StairsWay.DOWN, null);

            assertThat(token(pc).x()).isEqualTo(GROUND);
        }

        @Test
        void aPlayersUndoPutsThePcBack_pastTheWallThatStopsTheirDrags() {
            UUID undoId = UUID.randomUUID();
            take(player, pc, foot, StairsWay.UP, undoId);
            tokenCommands.moveToken(player, sessionId, mapId, new MoveTokenCommand(pc, GROUND, Y, null, true));
            assertThat(token(pc).x()).as("a drag is stopped").isGreaterThan(1050);
            refused(() -> undo.restore(player, sessionId, new RestoreCommand(undoId)), HttpStatus.CONFLICT,
                    "has moved since");
            tokenCommands.moveToken(player, sessionId, mapId, new MoveTokenCommand(pc, FIRST, Y, null, true));

            undo.restore(player, sessionId, new RestoreCommand(undoId));

            assertThat(token(pc)).extracting(TokenDto::x, TokenDto::y).containsExactly(GROUND, Y);
            refused(() -> undo.restore(player, sessionId, new RestoreCommand(undoId)), HttpStatus.NOT_FOUND, "");
        }

        @Test
        void aPlayersUndoDoesNotGoBackByStairsTheGmHasClosed() {
            UUID undoId = UUID.randomUUID();
            take(player, pc, foot, StairsWay.UP, undoId);

            tag(foot, "Foot", false, "A", null);
            refused(() -> undo.restore(player, sessionId, new RestoreCommand(undoId)), HttpStatus.CONFLICT,
                    "closed now");
            tag(foot, "Foot", true, "B", null);
            refused(() -> undo.restore(player, sessionId, new RestoreCommand(undoId)), HttpStatus.CONFLICT,
                    "closed now");
            assertThat(token(pc).x()).isEqualTo(FIRST);

            tag(foot, "Foot", true, "A", null);
            undo.restore(player, sessionId, new RestoreCommand(undoId));
            assertThat(token(pc).x()).isEqualTo(GROUND);
        }

        @Test
        void norByStairsMovedElsewhere_orBehindAWall() {
            tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, GROUND - 20, Y, null, true));
            UUID undoId = UUID.randomUUID();
            take(player, pc, foot, StairsWay.UP, undoId);

            objectCommands.moveObject(gm, sessionId, mapId, new MoveObjectCommand(foot, GROUND, Y + 5, 0, true));
            refused(() -> undo.restore(player, sessionId, new RestoreCommand(undoId)), HttpStatus.CONFLICT,
                    "closed now");
            // Back where they were, with a wall between them and where the PC stood
            objectCommands.moveObject(gm, sessionId, mapId, new MoveObjectCommand(foot, GROUND, Y, 0, true));
            UUID wall = wallCommands.addWall(gm, sessionId, mapId,
                    Dtos.addWall(GROUND - 10, 0, GROUND - 10, 1400, WallKind.WALL)).getFirst().wall().id();
            refused(() -> undo.restore(player, sessionId, new RestoreCommand(undoId)), HttpStatus.CONFLICT,
                    "closed now");
            assertThat(token(pc).x()).isEqualTo(FIRST);

            wallCommands.removeWall(gm, sessionId, mapId, new WallIdCommand(wall, null));
            undo.restore(player, sessionId, new RestoreCommand(undoId));
            assertThat(token(pc).x()).isEqualTo(GROUND - 20);
        }

        @Test
        void norWhenTheOtherEndIsMovedAwayOrShutOffFromIt() {
            UUID undoId = UUID.randomUUID();
            take(player, pc, foot, StairsWay.UP, undoId);

            objectCommands.moveObject(gm, sessionId, mapId, new MoveObjectCommand(top, FIRST + 30, Y, 0, true));
            refused(() -> undo.restore(player, sessionId, new RestoreCommand(undoId)), HttpStatus.CONFLICT,
                    "closed now");
            objectCommands.moveObject(gm, sessionId, mapId, new MoveObjectCommand(top, FIRST, Y, 0, true));
            tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, FIRST, Y, null, true));

            undo.restore(player, sessionId, new RestoreCommand(undoId));
            assertThat(token(pc).x()).isEqualTo(GROUND);
        }

        @Test
        void norByAnEndTheGmHasHiddenSince_butByOneThatWasHiddenAlready() {
            UUID undoId = UUID.randomUUID();
            take(player, pc, foot, StairsWay.UP, undoId);
            tag(top, "Top", false, null, "A");
            refused(() -> undo.restore(player, sessionId, new RestoreCommand(undoId)), HttpStatus.CONFLICT,
                    "closed now");
            tag(top, "Top", true, null, "A");
            undo.restore(player, sessionId, new RestoreCommand(undoId));

            tag(top, "Top", false, null, "A");
            UUID toHidden = UUID.randomUUID();
            take(player, pc, foot, StairsWay.UP, toHidden);
            undo.restore(player, sessionId, new RestoreCommand(toHidden));
            assertThat(token(pc).x()).isEqualTo(GROUND);
        }

        /** The end shows only once the PC arrives there: that the GM has hidden it since counts all the same. */
        @Test
        void norByAnEndFirstSeenOnArrival_thatTheGmHasHiddenSince() {
            tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(pc, 3));
            maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
            AwaitFog.done(fog);
            UUID undoId = UUID.randomUUID();
            take(player, pc, foot, StairsWay.UP, undoId);
            AwaitFog.done(fog);

            tag(top, "Top", false, null, "A");
            refused(() -> undo.restore(player, sessionId, new RestoreCommand(undoId)), HttpStatus.CONFLICT,
                    "closed now");
        }

        @ParameterizedTest
        @EnumSource(WallKind.class)
        void aPlayersPcDoesNotArriveOnAWall_norGoBackToWhereOneIsNow(WallKind kind) {
            UUID over = wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(FIRST, 0, FIRST, 1400, kind))
                    .getFirst().wall().id();
            refused(() -> take(player, pc, foot, StairsWay.UP, null), HttpStatus.CONFLICT, "closed at the other end");
            assertThat(token(pc).x()).isEqualTo(GROUND);
            wallCommands.removeWall(gm, sessionId, mapId, new WallIdCommand(over, null));

            UUID undoId = UUID.randomUUID();
            take(player, pc, foot, StairsWay.UP, undoId);
            wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(GROUND, 0, GROUND, 1400, kind));
            refused(() -> undo.restore(player, sessionId, new RestoreCommand(undoId)), HttpStatus.CONFLICT,
                    "closed now");
            assertThat(token(pc).x()).isEqualTo(FIRST);
        }

        /** A door one square wide with free ends: the stairs are shut, though there is room for a PC beside the door. */
        @ParameterizedTest
        @EnumSource(TokenSnap.class)
        void aDoorOverTheStairsShutsThem_alsoWithRoomBesideIt(TokenSnap snap) {
            maps.setTokenSnap(gm, sessionId, mapId, new MapTokenSnapCommand(snap));
            pc("Ragnar", FIRST, Y, null); // on the top, so the PC would arrive beside it
            UUID door = wallCommands.addWall(gm, sessionId, mapId,
                    Dtos.addWall(FIRST, Y - 35, FIRST, Y + 35, WallKind.DOOR)).getFirst().wall().id();

            refused(() -> take(player, pc, foot, StairsWay.UP, null), HttpStatus.CONFLICT, "closed at the other end");

            wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(door));
            take(player, pc, foot, StairsWay.UP, null);
            assertThat(token(pc).x()).isGreaterThan(1050);
        }

        @Test
        void aDoorClosedOverAPcOnTheStairsShutsThemForItToo_butNotForTheGm() {
            UUID undoId = UUID.randomUUID();
            take(player, pc, foot, StairsWay.UP, undoId);
            wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(FIRST, 0, FIRST, 1400, WallKind.DOOR));

            refused(() -> take(player, pc, top, StairsWay.DOWN, null), HttpStatus.CONFLICT, "There is a wall between");
            refused(() -> undo.restore(player, sessionId, new RestoreCommand(undoId)), HttpStatus.CONFLICT,
                    "closed now");
            take(gm, pc, top, StairsWay.DOWN, null);
            assertThat(token(pc).x()).isEqualTo(GROUND);
        }

        /** A PC in a doorway keeps the side it came from when taking the stairs is refused for the undo id. */
        @Test
        void aRefusedUndoIdLeavesTheSideThePcCameFrom() {
            UUID undoId = UUID.randomUUID();
            take(player, pc, foot, StairsWay.UP, undoId);
            take(player, pc, top, StairsWay.DOWN, null);
            UUID door = wallCommands.addWall(gm, sessionId, mapId,
                    Dtos.addWall(GROUND - 20, 0, GROUND - 20, 1400, WallKind.DOOR)).getFirst().wall().id();
            wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(door));
            tokenCommands.moveToken(player, sessionId, mapId, new MoveTokenCommand(pc, GROUND - 20, Y, null, true));
            wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(door));

            refused(() -> take(player, pc, foot, StairsWay.UP, undoId), HttpStatus.BAD_REQUEST, "in use");

            tokenCommands.moveToken(player, sessionId, mapId, new MoveTokenCommand(pc, GROUND + 100, Y, null, true));
            assertThat(token(pc).x()).isEqualTo(GROUND + 100);
        }

        @Test
        void norPastAWallPutBetweenItAndTheOtherEnd() {
            pc("Ragnar", FIRST, Y, null); // so it arrives beside the top
            UUID undoId = UUID.randomUUID();
            take(player, pc, foot, StairsWay.UP, undoId);
            TokenDto at = token(pc);
            for (double[] side : new double[][]{{-34, -34, 34, -34}, {34, -34, 34, 34}, {34, 34, -34, 34},
                    {-34, 34, -34, -34}}) {
                wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(FIRST + side[0], Y + side[1], FIRST + side[2],
                        Y + side[3], WallKind.WALL));
            }

            refused(() -> undo.restore(player, sessionId, new RestoreCommand(undoId)), HttpStatus.CONFLICT,
                    "closed now");
            assertThat(token(pc).x()).isEqualTo(at.x());
        }

        /** A sealed room that only the stairs lead to, and that they reach out of. */
        @Test
        void theWallsOfARoomNeverPutTheStairsOutsideIt() {
            objectCommands.updateObject(gm, sessionId, mapId, new UpdateObjectCommand(top, "Top", null, 2.5, 2.5, false,
                    true, false, false, null, null, null, null, null, null, null, tags(null, "A")));
            for (int[] side : new int[][]{{-65, -65, 65, -65}, {65, -65, 65, 65}, {65, 65, -65, 65},
                    {-65, 65, -65, -65}}) {
                wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(FIRST + side[0], Y + side[1],
                        FIRST + side[2], Y + side[3], WallKind.WALL));
            }

            take(player, pc, foot, StairsWay.UP, null);
            assertThat(token(pc).x()).as("arrives in the room").isEqualTo(FIRST);
            tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, FIRST - 80, Y, null, true));
            refused(() -> take(player, pc, top, StairsWay.DOWN, null), HttpStatus.CONFLICT, "a wall between");
        }

        @Test
        void aWayWalkedBesideTheMiddleIsKept_andAPlayerIsNotToldWhereItIs() {
            Stairs walked = new Stairs(null, new Stairs.Way("A", 0.25, -0.12346));
            update(top, "Top", true, walked);

            assertThat(object(gm, top).stairs()).isEqualTo(new Stairs(null, new Stairs.Way("A", 0.25, -0.1235)));
            assertThat(object(player, top).stairs()).isEqualTo(new Stairs(null, new Stairs.Way(null)));
            assertThat(take(player, pc, foot, StairsWay.UP, null).token().x()).isEqualTo(FIRST + 17.5);
            for (Double odd : new Double[]{0.51, Double.NaN, Double.NEGATIVE_INFINITY, null}) {
                refused(() -> update(top, "Top", true, new Stairs(null, new Stairs.Way("A", odd, 0.0))),
                        HttpStatus.BAD_REQUEST, "on the object");
            }
        }

        @Test
        void aPcWithADoorClosedOnItDoesNotTakeTheStairsBehindTheDoor() {
            UUID door = wallCommands.addWall(gm, sessionId, mapId,
                    Dtos.addWall(GROUND - 35, 0, GROUND - 35, 1400, WallKind.DOOR)).getFirst().wall().id();
            wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(door));
            tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, GROUND - 105, Y, null, true));
            tokenCommands.moveToken(player, sessionId, mapId, new MoveTokenCommand(pc, GROUND - 35, Y, null, true));
            wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(door));

            refused(() -> take(player, pc, foot, StairsWay.UP, null), HttpStatus.CONFLICT, "There is a wall between");

            wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(door));
            take(player, pc, foot, StairsWay.UP, null);
            assertThat(token(pc).x()).isEqualTo(FIRST);
        }

        @Test
        void theGmsUndoGoesBackAlsoWhenTheStairsAreGone() {
            UUID undoId = UUID.randomUUID();
            take(gm, pc, foot, StairsWay.UP, undoId);
            objectCommands.removeObject(gm, sessionId, mapId, new RemoveObjectCommand(foot, null));

            undo.restore(gm, sessionId, new RestoreCommand(undoId));

            assertThat(token(pc).x()).isEqualTo(GROUND);
        }

        @Test
        void eachMoveHasAnUndoIdOfItsOwn_andUndoingKeepsThePaceOfTakingThem() {
            UUID undoId = UUID.randomUUID();
            take(player, pc, foot, StairsWay.UP, undoId);
            refused(() -> take(player, pc, top, StairsWay.DOWN, undoId), HttpStatus.BAD_REQUEST, "in use");
            assertThat(token(pc).x()).isEqualTo(FIRST);

            tag(foot, "Foot", true, "B", null); // so that each undo is refused, and kept for the next
            assertThat(Stream.generate(() -> statusOf(() -> undo.restore(player, sessionId,
                    new RestoreCommand(undoId)))).limit(500))
                    .contains(HttpStatus.CONFLICT, HttpStatus.TOO_MANY_REQUESTS);
        }

        private HttpStatusCode statusOf(ThrowingCallable call) {
            return ((ResponseStatusException) catchThrowable(call)).getStatusCode();
        }

        @Test
        void aPlayersPcDoesNotReachStairsBehindAWall_howeverLarge() {
            tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, GROUND - 105, Y, null, true));
            UUID wall = wallCommands.addWall(gm, sessionId, mapId,
                    Dtos.addWall(GROUND - 60, 0, GROUND - 60, 1400, WallKind.WALL)).getFirst().wall().id();
            tokenCommands.updateToken(player, sessionId, mapId,
                    new UpdateTokenCommand(pc, "Vasana", "#ff0000", null, 4.0));

            refused(() -> take(player, pc, foot, StairsWay.UP, null), HttpStatus.CONFLICT,
                    "a wall between Vasana and the stairs");

            wallCommands.removeWall(gm, sessionId, mapId, new WallIdCommand(wall, null));
            take(player, pc, foot, StairsWay.UP, null);
            assertThat(token(pc).x()).isEqualTo(FIRST);
        }

        @Test
        void playersDoNotMoveStairs_whateverTheGmLetsThemMove() {
            objectCommands.updateObject(gm, sessionId, mapId, new UpdateObjectCommand(top, "Top", null, 1, 1, true,
                    true, false, false, null, null, null, null, null, null, null, tags(null, "A")));

            refused(() -> objectCommands.moveObject(player, sessionId, mapId,
                    new MoveObjectCommand(top, 700, 700, 0, true)), HttpStatus.FORBIDDEN, "has not allowed players");
            assertThat(object(player, top).playersCanMove()).isFalse();
            assertThat(object(gm, top).playersCanMove()).isTrue();
            objectCommands.moveObject(gm, sessionId, mapId, new MoveObjectCommand(top, 1400, Y, 0, true));

            // No stairs any more, so what the GM allowed holds
            objectCommands.updateObject(gm, sessionId, mapId, new UpdateObjectCommand(top, "Top", null, 1, 1, true,
                    true, false, false, null, null, null, null, null, null, null, Stairs.NONE));
            objectCommands.moveObject(player, sessionId, mapId, new MoveObjectCommand(top, 700, 700, 0, true));
            assertThat(object(gm, top).x()).isEqualTo(700);
        }

        @Test
        void undoIsTheirsWhoTookThem_andWaitsWhileThePlayersArePaused() {
            UUID undoId = UUID.randomUUID();
            take(player, pc, foot, StairsWay.UP, undoId);

            refused(() -> undo.restore(gm, sessionId, new RestoreCommand(undoId)), HttpStatus.FORBIDDEN,
                    "Only the one who deleted it");
            settings.updateSettings(gm, sessionId, new SettingsChange(null, null, null, null, null, null, null, true));
            refused(() -> undo.restore(player, sessionId, new RestoreCommand(undoId)), HttpStatus.FORBIDDEN,
                    "paused");
            refused(() -> take(player, pc, top, StairsWay.DOWN, null), HttpStatus.FORBIDDEN, "paused");
            assertThat(take(gm, pc, top, StairsWay.DOWN, null).token().x()).isEqualTo(GROUND);
        }

        @Test
        void onlyFromTheStairs_andByWhoMayMoveIt() {
            UUID others = pc("Ragnar", GROUND, Y, null);
            settings.updateSettings(gm, sessionId, Dtos.settings(false, false, false));
            refused(() -> take(player, others, foot, StairsWay.UP, null), HttpStatus.FORBIDDEN, "your own PC");
            refused(() -> take(player, pc, top, StairsWay.DOWN, null), HttpStatus.CONFLICT,
                    "Vasana is no longer on the stairs");
        }

        @Test
        void whatAPlayerMayNotKnowIsRefusedAsWhatDoesNotExist() {
            tag(foot, "Foot", false, "A", null);
            refused(() -> take(player, pc, foot, StairsWay.UP, null), HttpStatus.NOT_FOUND, "Object not found");
            refused(() -> take(player, pc, UUID.randomUUID(), StairsWay.UP, null), HttpStatus.NOT_FOUND,
                    "Object not found");

            // A tag without a match, and no tag at all, sound the same to a player; the GM is told which
            tag(foot, "Foot", true, "Q", null);
            refused(() -> take(player, pc, foot, StairsWay.UP, null), HttpStatus.CONFLICT,
                    "These stairs do not go up.");
            refused(() -> take(gm, pc, foot, StairsWay.UP, null), HttpStatus.CONFLICT,
                    "No other stairs on this map have tag Q.");
            tag(foot, "Foot", true, null, null);
            refused(() -> take(player, pc, foot, StairsWay.UP, null), HttpStatus.CONFLICT,
                    "These stairs do not go up.");
        }

        @Test
        void theGmIsToldWhenThePlayersCannotGoBack_andThePlayersAreNot() {
            tag(top, "Top", false, null, "A");

            BoardEvent taken = take(player, pc, foot, StairsWay.UP, null);

            assertThat(taken.stairs().backHiddenId()).isEqualTo(top);
            assertThat(filter.forPlayers(taken).stairs().backHiddenId()).isNull();
            assertThat(filter.forPlayers(taken).stairs().way()).isEqualTo(StairsWay.UP);
        }

        @Test
        void anArrivalBesideNobodyWouldTellOfAHiddenNpc_soItCountsOnlyWhomThePlayersSee() {
            UUID npc = tokenCommands.addToken(gm, sessionId, mapId,
                    Dtos.addToken(TokenType.NPC, "Assassin", null, FIRST, Y, "#000000", null, null)).token().id();

            take(player, pc, foot, StairsWay.UP, null);
            assertThat(token(pc).x()).isEqualTo(FIRST);

            take(player, pc, top, StairsWay.DOWN, null);
            tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(npc, true));
            take(player, pc, foot, StairsWay.UP, null);
            assertThat(Math.hypot(token(pc).x() - FIRST, token(pc).y() - Y)).isEqualTo(70);
        }

        @Test
        void ofAnNpcTheGmTookThePlayersSeeOnlyThatItIsElsewhere() {
            UUID npc = tokenCommands.addToken(gm, sessionId, mapId,
                    Dtos.addToken(TokenType.NPC, "Orc", null, GROUND, Y, "#000000", null, null)).token().id();
            tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(npc, true));

            BoardEvent taken = take(gm, npc, foot, StairsWay.UP, null);

            assertThat(taken.stairs()).isNotNull();
            assertThat(filter.forPlayers(taken).token().id()).isEqualTo(npc);
            assertThat(filter.forPlayers(taken).stairs()).isNull();
        }

        @Test
        void thePcExploresFromWhereItArrives_andNothingBetween() {
            tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(pc, 3));
            maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
            AwaitFog.done(fog);

            take(gm, pc, foot, StairsWay.UP, null);
            AwaitFog.done(fog);

            assertThat(fog.context(mapId).explored().at(FIRST, Y)).isTrue();
            assertThat(fog.context(mapId).explored().at(700, Y)).isFalse();
            assertThat(fog.context(mapId).explored().at(1400, Y)).isFalse();
        }
    }

    @Nested
    class WhatThePlayersGet {

        @Test
        void onlyThatAWayWorks_neverItsTag() {
            assertThat(object(player, foot).stairs()).isEqualTo(new Stairs(new Stairs.Way(null), null));
            assertThat(object(gm, foot).stairs()).isEqualTo(tags("A", null));
        }

        @Test
        void nothingOfATagWithoutAMatch() {
            UUID lone = stairs("Lone", 700, true, "C", "D");

            assertThat(object(player, lone).stairs()).isNull();
            assertThat(object(gm, lone).stairs()).isEqualTo(tags("C", "D"));
        }

        @Test
        void theOtherEndIsSentAgainWhenItBeginsOrCeasesToWork() {
            List<BoardEvent> events = tag(top, "Top", true, null, "B");

            assertThat(events).extracting(e -> e.object().id()).containsExactly(top, foot);
            assertThat(events).allSatisfy(e -> assertThat(filter.forPlayers(e).object().stairs()).isNull());

            events = tag(top, "Top", true, null, "A");

            assertThat(events).allSatisfy(e -> assertThat(filter.forPlayers(e).object().stairs()).isNotNull());

            events = objectCommands.removeObject(gm, sessionId, mapId, new RemoveObjectCommand(top, null));

            assertThat(events).extracting(BoardEvent::type)
                    .containsExactly(EventType.OBJECT_REMOVED, EventType.OBJECT_UPDATED);
            assertThat(filter.forPlayers(events.getLast()).object().stairs()).isNull();
        }

        @Test
        void withFog_theStairsTheyFindAreSentWithoutTheTag() {
            tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(pc, 3));
            maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));

            assertThat(mapOf(player).objects()).extracting(MapObjectDto::id, MapObjectDto::stairs)
                    .containsExactly(tuple(foot, new Stairs(new Stairs.Way(null), null)));
        }

        @Test
        void withFog_theStairsAPcComesUponAreSentWithoutTheTag() {
            tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(pc, 3));
            maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
            assertThat(mapOf(player).objects()).extracting(MapObjectDto::id).containsExactly(foot);

            tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, FIRST - 20, Y, null, true));

            AwaitFog.done(fog);
            FogUpdate told = recorder.changes.stream().filter(c -> c.mapId().equals(mapId) && c.players() != null)
                    .reduce((first, second) -> second).orElseThrow().players().fogUpdate();
            assertThat(told.revealedObjects()).extracting(MapObjectDto::id, MapObjectDto::stairs)
                    .containsExactly(tuple(top, new Stairs(null, new Stairs.Way(null))));
        }
    }

    @Nested
    class Tags {

        @Test
        void aThirdStairsWithTheTagAreRefused_andThePairGoesOnWorking() {
            UUID third = stairs("Third", 700, true, null, null);

            refused(() -> tag(third, "Third", true, "a", null), HttpStatus.CONFLICT,
                    "Tag a already joins Foot and Top");

            assertThat(object(gm, third).stairs()).isNull();
            take(player, pc, foot, StairsWay.UP, null);
        }

        @Test
        void aTagIsShort_andTheTwoWaysOfAnObjectHaveDifferentOnes() {
            refused(() -> tag(foot, "Foot", true, "ABCDE", null), HttpStatus.BAD_REQUEST, "at most 4");
            refused(() -> tag(foot, "Foot", true, "b", "B"), HttpStatus.BAD_REQUEST, "different tags");
        }

        @Test
        void anEditThatSaysNothingOfStairsKeepsThem() {
            update(foot, "Steps", true, null);
            assertThat(object(gm, foot).stairs()).isEqualTo(tags("A", null));

            update(foot, "Steps", true, Stairs.NONE);
            assertThat(object(gm, foot).stairs()).isNull();
        }

        @Test
        void aCopyOnTheSameMapHasNoTag_andOnAnotherMapKeepsIt() {
            UUID here = objectCommands.duplicateObject(gm, sessionId, mapId, new DuplicateObjectCommand(foot, null))
                    .getFirst().object().id();
            assertThat(object(gm, here).stairs()).isNull();

            UUID other = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();
            BoardEvent there = objectCommands.duplicateObject(gm, sessionId, other,
                    new DuplicateObjectCommand(foot, null, mapId, null, null)).getFirst();
            assertThat(there.object().stairs()).isEqualTo(tags("A", null));
            assertThat(there.takenTags()).isNull();
        }

        @Test
        void aFlightDeletedAndPutBackLosesATagTakenMeanwhile_andTheGmsAreTold() {
            UUID undoId = UUID.randomUUID();
            objectCommands.removeObject(gm, sessionId, mapId, new RemoveObjectCommand(top, undoId));
            stairs("New top", 700, true, null, "A");

            BoardEvent back = undo.restore(gm, sessionId, new RestoreCommand(undoId)).getFirst();

            assertThat(back.object().stairs()).isNull();
            assertThat(back.takenTags()).containsExactly("a");
            assertThat(filter.forPlayers(back).takenTags()).isNull();
        }

        @Test
        void anArchiveOfTheGeneratorBringsItsTags_butNotThoseTaken() {
            List<BoardEvent> events = imports.importObjects(gm, sessionId, mapId, "Tower.objects.zip",
                    new ByteArrayInputStream(ObjectsArchives.of("""
                            [{"name":"Up","width":1,"height":2,"stairs":{"up":{"tag":"B"}}},
                             {"name":"Both","width":2,"height":2,"stairs":{"up":{"tag":"A"},"down":{"tag":"b"}}},
                             {"name":"Third","width":2,"height":2,"stairs":{"down":{"tag":"B"}}}]""")),
                    700, 700, false);

            assertThat(events).filteredOn(e -> e.type() == EventType.OBJECT_ADDED)
                    .extracting(e -> e.object().stairs(), BoardEvent::takenTags)
                    .containsExactly(tuple(tags("B", null), null), tuple(tags(null, "b"), List.of("A")),
                            tuple(null, List.of("B")));
        }

        @Test
        void aMapFileKeepsThem() throws IOException {
            ByteArrayOutputStream file = new ByteArrayOutputStream();
            mapFiles.export(gm, sessionId, mapId, true, true, file);

            UUID copy = mapFiles.importMap(gm, sessionId, new ByteArrayInputStream(file.toByteArray())).mapId();

            assertThat(board(snapshots, gm, sessionId).maps()).filteredOn(m -> m.id().equals(copy))
                    .flatExtracting(MapBoardDto::objects).extracting(MapObjectDto::stairs)
                    .containsExactly(tags("A", null), tags(null, "a"));
        }
    }

    @Nested
    class Making {

        private final UUID low = UUID.randomUUID();
        private final UUID high = UUID.randomUUID();
        private final UUID undoId = UUID.randomUUID();

        private List<BoardEvent> make(MakeStairsCommand.End from, MakeStairsCommand.End to, String tag) {
            return stairsCommands.make(gm, sessionId, mapId, new MakeStairsCommand(from, to, tag, undoId));
        }

        private MakeStairsCommand.End place(UUID id, double x) {
            return new MakeStairsCommand.End(id, x, 700.0);
        }

        private MakeStairsCommand.End on(UUID id) {
            return new MakeStairsCommand.End(id, null, null);
        }

        @Test
        void onTheBareMap_hiddenLockedObjectsThatShowNothing_whichUndoTakesAway() {
            make(place(low, 140), place(high, 1400), "B");

            assertThat(List.of(object(gm, low), object(gm, high))).allSatisfy(o -> {
                assertThat(o.color()).endsWith("00").hasSize(9);
                assertThat(o.locked()).isTrue();
                assertThat(o.revealed()).isFalse();
            });
            assertThat(object(gm, low).stairs()).isEqualTo(tags("B", null));
            assertThat(object(gm, high).stairs()).isEqualTo(tags(null, "B"));

            undo.restore(gm, sessionId, new RestoreCommand(undoId));

            assertThat(mapOf(gm).objects()).extracting(MapObjectDto::id).containsExactly(foot, top);
        }

        @Test
        void aMiddleFloorsObjectGetsItsSecondWay_whichUndoTakesAgain() {
            make(on(top), place(high, 1400), "B");
            assertThat(object(gm, top).stairs()).isEqualTo(tags("B", "a"));

            undo.restore(gm, sessionId, new RestoreCommand(undoId));

            assertThat(object(gm, top).stairs()).isEqualTo(tags(null, "a"));
            assertThat(mapOf(gm).objects()).hasSize(2);
        }

        @Test
        void anEndUsedForOtherStairsSinceStaysWhenTheyAreUndone() {
            make(place(low, 140), place(high, 1400), "B");
            stairsCommands.make(gm, sessionId, mapId,
                    new MakeStairsCommand(on(high), place(UUID.randomUUID(), 2000), "C", null));

            undo.restore(gm, sessionId, new RestoreCommand(undoId));

            assertThat(object(gm, high).stairs()).isEqualTo(tags("C", null));
            assertThat(mapOf(gm).objects()).extracting(MapObjectDto::id).doesNotContain(low);
        }

        @Test
        void refusedWhereTheyWouldNotWork() {
            refused(() -> make(place(low, 140), place(high, 1400), "A"), HttpStatus.CONFLICT, "Tag A is on Foot");
            refused(() -> make(place(low, 140), place(high, 1400), " "), HttpStatus.BAD_REQUEST, "tag is required");
            refused(() -> make(on(foot), place(high, 1400), "B"), HttpStatus.CONFLICT,
                    "Foot already goes up, with tag A");
            refused(() -> make(on(foot), on(foot), "B"), HttpStatus.BAD_REQUEST, "same place");
            refused(() -> make(null, on(foot), "B"), HttpStatus.BAD_REQUEST, "required");
            refused(() -> make(new MakeStairsCommand.End(low, 1.0, null), place(high, 1400), "B"),
                    HttpStatus.BAD_REQUEST, "Both x and y");
            refused(() -> stairsCommands.make(player, sessionId, mapId,
                    new MakeStairsCommand(place(low, 140), place(high, 1400), "B", null)), HttpStatus.FORBIDDEN, "");
            assertThat(mapOf(gm).objects()).hasSize(2);
        }
    }
}
