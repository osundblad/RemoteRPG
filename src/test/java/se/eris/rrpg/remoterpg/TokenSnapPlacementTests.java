package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CopyTokensCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SettingsChange;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The GM's token snap: tokens go anywhere by default, and on half squares or square centres once the GM says so,
 * however they are put down (added, copied or moved) and by whoever.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class TokenSnapPlacementTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    BoardSettings boardSettings;
    @Autowired
    MapService maps;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Snapping", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo p = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);
    }

    @Test
    void tokensArePutDownFreelyByDefault() {
        assertThat(snapshots.snapshot(player, sessionId).settings().tokenSnap()).isEqualTo(TokenSnap.FREE);
        UUID id = addPc(12, 13);

        BoardEvent moved = move(player, id, 101, 52, true);

        assertThat(moved.token()).extracting(TokenDto::x, TokenDto::y).containsExactly(101.0, 52.0);
    }

    @Test
    void onlyTheGmSetsTheSnapAndEverybodySeesIt() {
        assertThatThrownBy(() -> setSnap(player, TokenSnap.GRID))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        BoardEvent event = setSnap(gm, TokenSnap.HALF);

        assertThat(event.settings().tokenSnap()).isEqualTo(TokenSnap.HALF);
        assertThat(snapshots.snapshot(player, sessionId).settings().tokenSnap()).isEqualTo(TokenSnap.HALF);
        // The other rules stay as they were.
        assertThat(event.settings().playersDraw()).isTrue();
    }

    @Test
    void onTheGridAPlayersMoveLandsInTheMiddleOfTheSquare() {
        UUID id = addPc(12, 13);
        setSnap(gm, TokenSnap.GRID);

        BoardEvent stepping = move(player, id, 150, 20, false);
        BoardEvent dropped = move(player, id, 150, 80, true);

        assertThat(stepping.token()).extracting(TokenDto::x, TokenDto::y).containsExactly(175.0, 35.0);
        assertThat(dropped.token()).extracting(TokenDto::x, TokenDto::y).containsExactly(175.0, 105.0);
        assertThat(tokenOf(mapId, id)).extracting(TokenDto::x, TokenDto::y).containsExactly(175.0, 105.0);
    }

    @Test
    void onHalfSquaresAGmMoveLandsOnTheNearestCentreCornerOrEdge() {
        UUID id = addPc(12, 13);
        setSnap(gm, TokenSnap.HALF);

        move(gm, id, 50, 100, true);

        assertThat(tokenOf(mapId, id)).extracting(TokenDto::x, TokenDto::y).containsExactly(35.0, 105.0);
    }

    @Test
    void addedAndCopiedTokensAreSnappedToo() {
        UUID id = addPc(12, 13);
        setSnap(gm, TokenSnap.GRID);
        UUID added = addPc(80, 150);
        UUID cellar = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();

        List<BoardEvent> copies = tokenCommands.copyTokens(gm, sessionId, cellar,
                new CopyTokensCommand(List.of(id), 200, 10));

        assertThat(tokenOf(mapId, added)).extracting(TokenDto::x, TokenDto::y).containsExactly(105.0, 175.0);
        assertThat(copies).singleElement().extracting(e -> e.token().x(), e -> e.token().y())
                .containsExactly(175.0, 35.0);
        // Snapping applies to where tokens are put from now on; the one already down stays where it was.
        assertThat(tokenOf(mapId, id)).extracting(TokenDto::x, TokenDto::y).containsExactly(12.0, 13.0);
    }

    @Test
    void backToFreeTheTokensGoAnywhereAgain() {
        UUID id = addPc(12, 13);
        setSnap(gm, TokenSnap.GRID);
        setSnap(gm, TokenSnap.FREE);

        BoardEvent moved = move(player, id, 101, 52, true);

        assertThat(moved.token()).extracting(TokenDto::x, TokenDto::y).containsExactly(101.0, 52.0);
    }

    private BoardEvent setSnap(ParticipantPrincipal who, TokenSnap snap) {
        return boardSettings.updateSettings(who, sessionId, new SettingsChange(null, null, null, null, snap));
    }

    private UUID addPc(double x, double y) {
        return tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.PC, "Hero", null, x, y,
                "#ff0000", player.participantId(), null)).token().id();
    }

    private BoardEvent move(ParticipantPrincipal who, UUID id, double x, double y, boolean done) {
        return tokenCommands.moveToken(who, sessionId, mapId, new MoveTokenCommand(id, x, y, done));
    }

    private TokenDto tokenOf(UUID map, UUID tokenId) {
        return snapshots.snapshot(gm, sessionId).maps().stream()
                .filter(m -> m.id().equals(map)).findFirst().orElseThrow()
                .tokens().stream().filter(t -> t.id().equals(tokenId)).findFirst().orElseThrow();
    }
}
