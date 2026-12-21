package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.MapTokenSnapCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.WallCommands;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * Token sizes in play: a token is ½, 1, 2, 3 or 4 squares across, 1 unless given another. A new size keeps the top
 * left of its footprint where it was; on the grid a token an even number of squares across lands on a grid corner. The
 * GM sizes any token, a player the tokens they control. Copies keep their size, and the players see an NPC once the
 * center of any square of its footprint is in view.
 */
@ApplicationTest
class TokenSizesTests {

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
    WallCommands wallCommands;
    @Autowired
    FogService fog;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Sizes", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        player = campaign.player();
    }

    @Test
    void aTokenIsOneSquareAcrossUnlessGivenASize() {
        TokenDto pc = addPc(100, 100, null);
        TokenDto troll = addNpc("Troll", 300, 100, 3.0);

        assertThat(pc.size()).isEqualTo(1.0);
        assertThat(troll.size()).isEqualTo(3.0);
        assertThat(tokenOf(mapId, troll.id()).size()).isEqualTo(3.0);
    }

    @Test
    void aSizeThereIsNoneOfIsRefused() {
        refused(() -> addNpc("Troll", 300, 100, 1.5), HttpStatus.BAD_REQUEST, "Size must be 0.5, 1, 2, 3 or 4");
        TokenDto rat = addNpc("Rat", 100, 100, 0.5);
        refused(() -> resize(gm, rat, 5.0), HttpStatus.BAD_REQUEST, "Size must be 0.5, 1, 2, 3 or 4");
    }

    @Test
    void aNewSizeKeepsTheTopLeftOfTheFootprint_soGrowingAndShrinkingBackPutsItBack() {
        TokenDto ogre = addNpc("Ogre", 100, 100, null);

        TokenDto grown = resize(gm, ogre, 3.0).token();
        TokenDto back = resize(gm, ogre, 1.0).token();

        assertThat(grown).extracting(TokenDto::x, TokenDto::y, TokenDto::size).containsExactly(170.0, 170.0, 3.0);
        assertThat(back).extracting(TokenDto::x, TokenDto::y, TokenDto::size).containsExactly(100.0, 100.0, 1.0);
    }

    @Test
    void onTheGridAResizedTokenStillCoversWholeSquares() {
        setSnap(mapId, TokenSnap.GRID);
        TokenDto ogre = addNpc("Ogre", 20, 20, null); // in the square from (0, 0) to (70, 70)

        assertThat(ogre).extracting(TokenDto::x, TokenDto::y).containsExactly(35.0, 35.0);
        assertThat(resize(gm, ogre, 2.0).token()).extracting(TokenDto::x, TokenDto::y).containsExactly(70.0, 70.0);
        assertThat(resize(gm, ogre, 4.0).token()).extracting(TokenDto::x, TokenDto::y).containsExactly(140.0, 140.0);
        assertThat(resize(gm, ogre, 0.5).token()).extracting(TokenDto::x, TokenDto::y).containsExactly(35.0, 35.0);
    }

    @Test
    void onTheGridABigTokenIsPutDownOnACorner_addedAndMoved() {
        setSnap(mapId, TokenSnap.GRID);

        TokenDto ogre = addNpc("Ogre", 100, 100, 2.0);
        BoardEvent moved = tokenCommands.moveToken(gm, sessionId, mapId, Dtos.moveToken(ogre.id(), 150, 120, true));

        assertThat(ogre).extracting(TokenDto::x, TokenDto::y).containsExactly(70.0, 70.0);
        assertThat(moved.token()).extracting(TokenDto::x, TokenDto::y).containsExactly(140.0, 140.0);
    }

    @Test
    void anEditWithoutASizeKeepsItAndTheTokenWhereItIs() {
        TokenDto ogre = addNpc("Ogre", 100, 100, 2.0);

        TokenDto renamed = tokenCommands.updateToken(gm, sessionId, mapId,
                new UpdateTokenCommand(ogre.id(), "Big Ogre", "#777777", null, null)).token();

        assertThat(renamed).extracting(TokenDto::label, TokenDto::x, TokenDto::y, TokenDto::size)
                .containsExactly("Big Ogre", 100.0, 100.0, 2.0);
    }

    @Test
    void aPlayerSizesTheirOwnPc_butNoOtherToken() {
        TokenDto pc = addPc(100, 100, null);
        TokenDto ogre = addNpc("Ogre", 300, 100, null);

        assertThat(resize(player, pc, 2.0).token().size()).isEqualTo(2.0);
        refused(() -> resize(player, ogre, 2.0), HttpStatus.FORBIDDEN, "your own token");
        assertThat(tokenOf(mapId, ogre.id()).size()).isEqualTo(1.0);
    }

    @Test
    void aCopyKeepsItsSize_andSpreadsSoTheBigOnesDoNotOverlap() {
        TokenDto ogre = addNpc("Ogre", 100, 100, 3.0);
        TokenDto rat = addNpc("Rat", 400, 100, 0.5);
        UUID cellar = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();

        List<BoardEvent> copies = tokenCommands.copyTokens(gm, sessionId, cellar,
                Dtos.copyTokens(List.of(ogre.id(), rat.id()), 200, 200));

        assertThat(copies).extracting(e -> e.token().label(), e -> e.token().size(), e -> e.token().x())
                .containsExactly(tuple("Ogre", 3.0, 200.0), tuple("Rat", 0.5, 420.0));
    }

    /**
     * Alice's PC stands west of a wall at x = 280. An NPC centered just east of it is out of sight at one square across;
     * at three, the west column of its footprint is in front of the wall, and the players see it.
     */
    @Test
    void thePlayersSeeANpcOnceTheCentreOfAnySquareOfItsFootprintIsInView() {
        TokenDto pc = addPc(140, 210, null);
        tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(pc.id(), 6));
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(280, 0, 280, 700, WallKind.WALL));
        TokenDto goblin = addNpc("Goblin", 315, 210, null);
        TokenDto troll = addNpc("Troll", 315, 210, 3.0);
        for (TokenDto npc : List.of(goblin, troll)) {
            tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(npc.id(), true));
        }
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
        AwaitFog.done(fog);

        List<TokenDto> seen = board(snapshots, player, sessionId).maps().stream()
                .filter(m -> m.id().equals(mapId)).findFirst().orElseThrow().tokens();

        assertThat(seen).extracting(TokenDto::label).contains("Troll").doesNotContain("Goblin");
    }

    private TokenDto addPc(double x, double y, Double size) {
        return tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.PC, "Hero", null, x, y,
                "#ff0000", player.participantId(), null, null, size)).token();
    }

    private TokenDto addNpc(String label, double x, double y, Double size) {
        return tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, label, null, x, y,
                "#777777", null, null, null, size)).token();
    }

    private BoardEvent resize(ParticipantPrincipal who, TokenDto token, Double size) {
        return tokenCommands.updateToken(who, sessionId, mapId,
                new UpdateTokenCommand(token.id(), token.label(), token.color(), token.imageId(), size));
    }

    private void setSnap(UUID map, TokenSnap snap) {
        maps.setTokenSnap(gm, sessionId, map, new MapTokenSnapCommand(snap));
    }

    private TokenDto tokenOf(UUID map, UUID tokenId) {
        return board(snapshots, gm, sessionId).maps().stream()
                .filter(m -> m.id().equals(map)).findFirst().orElseThrow()
                .tokens().stream().filter(t -> t.id().equals(tokenId)).findFirst().orElseThrow();
    }
}
