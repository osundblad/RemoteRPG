package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.domain.WallThickness;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.AddWallsCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EraseWallPartsCommand.Part;
import se.eris.rrpg.remoterpg.dto.EraseWallPartsCommand.Span;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.SessionSettings;
import se.eris.rrpg.remoterpg.dto.SettingsChange;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.service.WallCommands;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** How thick walls are drawn: thin, medium or thick, the last two as wide as the campaign sets them. */
@ApplicationTest
class WallThicknessTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    BoardSettings boardSettings;
    @Autowired
    UndoService undoService;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Walls", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        player = campaign.player();
    }

    private List<WallDto> walls() {
        return board(snapshots, gm, sessionId).maps().getFirst().walls();
    }

    private UUID wall(double x1, double x2, WallThickness thickness) {
        return wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(x1, 0, x2, 0, WallKind.WALL, "#654321",
                null, null, thickness)).getFirst().wall().id();
    }

    @Test
    void aWallIsDrawnAsThickAsTheGmChose_thinWhenNothingIsSaid() {
        BoardEvent event = wallCommands.addWall(gm, sessionId, mapId,
                new AddWallCommand(0, 0, 70, 0, WallKind.WALL, null, null, null, WallThickness.MEDIUM)).getFirst();
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(0, 70, 70, 70, WallKind.WALL));

        assertThat(event.wall().thickness()).isEqualTo(WallThickness.MEDIUM);
        assertThat(walls()).extracting(WallDto::y1, WallDto::thickness)
                .containsExactlyInAnyOrder(tuple(0.0, WallThickness.MEDIUM), tuple(70.0, WallThickness.THIN));
    }

    @Test
    void severalSegmentsAtOnceAreAllAsThick() {
        wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(
                List.of(Dtos.wallSegment(0, 0, 70, 0), Dtos.wallSegment(70, 0, 70, 70)), WallKind.WALL, null,
                WallThickness.THICK));

        assertThat(walls()).extracting(WallDto::thickness).containsOnly(WallThickness.THICK).hasSize(2);
    }

    @Test
    void whatIsLeftOfAWallWhenPartsAreErasedKeepsItsThickness() {
        UUID thick = wall(0, 700, WallThickness.THICK);

        wallCommands.eraseWallParts(gm, sessionId, mapId,
                Dtos.eraseWallParts(List.of(new Part(thick, List.of(new Span(0.4, 0.6))))));

        assertThat(walls()).extracting(WallDto::x1, WallDto::x2, WallDto::thickness).containsExactlyInAnyOrder(
                tuple(0.0, 280.0, WallThickness.THICK), tuple(420.0, 700.0, WallThickness.THICK));
    }

    @Test
    void aDoorCuttingAWallLeavesItsPiecesAsThick_andUndoPutsTheWallBackAsItWas() {
        UUID medium = wall(0, 700, WallThickness.MEDIUM);
        UUID door = UUID.randomUUID();
        UUID undoId = UUID.randomUUID();

        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(280, 0, 350, 0, WallKind.DOOR, null, door,
                undoId));

        assertThat(walls()).filteredOn(w -> w.kind() == WallKind.WALL).extracting(WallDto::thickness)
                .containsOnly(WallThickness.MEDIUM).hasSize(2);
        wallCommands.removeWall(gm, sessionId, mapId, new WallIdCommand(door, null));
        undoService.restore(gm, sessionId, new RestoreCommand(undoId));
        assertThat(walls()).extracting(WallDto::id, WallDto::thickness)
                .containsExactly(tuple(medium, WallThickness.MEDIUM));
    }

    @Test
    void theCampaignSetsHowThickMediumAndThickWallsAre_18And30ByDefault() {
        SessionSettings defaults = board(snapshots, gm, sessionId).settings();
        assertThat(defaults.mediumWallThickness()).isEqualTo(18);
        assertThat(defaults.thickWallThickness()).isEqualTo(30);

        BoardEvent event = boardSettings.updateSettings(gm, sessionId,
                new SettingsChange(null, null, null, null, null, 24, null));
        assertThat(event.settings().mediumWallThickness()).isEqualTo(24);
        assertThat(event.settings().thickWallThickness()).isEqualTo(30);

        boardSettings.updateSettings(gm, sessionId, new SettingsChange(null, null, null, null, null, null, 44));
        SessionSettings now = board(snapshots, player, sessionId).settings();
        assertThat(now.mediumWallThickness()).isEqualTo(24);
        assertThat(now.thickWallThickness()).isEqualTo(44);
        // A change of other settings leaves them as they are.
        boardSettings.updateSettings(gm, sessionId, new SettingsChange(null, null, null, 20, TokenSnap.FREE));
        assertThat(board(snapshots, gm, sessionId).settings().mediumWallThickness()).isEqualTo(24);
    }

    @ParameterizedTest
    @ValueSource(ints = {5, 0, -1, 81})
    void aWallThicknessOutsideItsRangeIsRefused(int pixels) {
        refused(() -> boardSettings.updateSettings(gm, sessionId,
                new SettingsChange(null, null, null, null, null, pixels, null)), HttpStatus.BAD_REQUEST,
                "A wall thickness must be between 6 and 80 pixels");
        refused(() -> boardSettings.updateSettings(gm, sessionId,
                new SettingsChange(null, null, null, null, null, null, pixels)), HttpStatus.BAD_REQUEST,
                "A wall thickness must be between 6 and 80 pixels");
    }

    @Test
    void onlyTheGmSetsTheWallThicknesses() {
        refused(() -> boardSettings.updateSettings(player, sessionId,
                new SettingsChange(null, null, null, null, null, 24, null)), HttpStatus.FORBIDDEN, "game master");
    }
}
