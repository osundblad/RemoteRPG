package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.DuplicateObjectCommand;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.FogDto;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.GlowDto;
import se.eris.rrpg.remoterpg.dto.LightSettings;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RemoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.ResizeMapCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetTokenLightCommand;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.UpdateObjectCommand;
import se.eris.rrpg.remoterpg.fog.PatchRuns;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.FogChanged;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.LightService;
import se.eris.rrpg.remoterpg.service.LimitSettings;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.ObjectImportService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.WallCommands;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.Duration;
import java.util.Base64;
import java.util.BitSet;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.within;
import static se.eris.rrpg.remoterpg.QuickWaits.await;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** Objects that shine, tokens that carry a light, and what the players get of a dark map. */
@ApplicationTest
class LightTests {

    private static final Light TORCH = new Light(3, "#ffcc88", 0.8, true, true);

    @Autowired
    LimitSettings limitSettings;
    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    MapService maps;
    @Autowired
    ObjectCommands objects;
    @Autowired
    ObjectImportService objectImports;
    @Autowired
    TokenCommands tokens;
    @Autowired
    WallCommands walls;
    @Autowired
    FogService fog;
    @Autowired
    LightService lights;
    @Autowired
    ArchiveService archives;
    @Autowired
    FogChangeRecorder recorder;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Dungeon", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        player = campaign.player();
    }

    /** A limit reached already: what is there can be changed, lit and put out, and a party still moves to the map. */
    @Test
    void aMapTakesNoMoreLightsThanItCanHave_butThoseItHasGoOnAsBefore() {
        UUID lamp = lamp(1, 1, TORCH);
        for (int i = 0; i < 8; i++) {
            lamp(2 + i, 1, TORCH);
        }
        UUID rat = npc(3, 3);
        light(rat, TORCH);
        UUID cat = npc(4, 4);
        UUID plain = lamp(5, 5, null);
        limitSettings.change(Map.of("lightsPerMap", 10L), null);
        try {
            String full = "This map has 10 lights, the most it can have";
            refused(() -> light(cat, TORCH), HttpStatus.BAD_REQUEST, full);
            refused(() -> shine(plain, TORCH, null), HttpStatus.BAD_REQUEST, full);
            refused(() -> objects.duplicateObject(gm, sessionId, mapId, new DuplicateObjectCommand(lamp, null)),
                    HttpStatus.BAD_REQUEST, full);
            assertThat(object(plain).light()).isNull();

            light(rat, TORCH.withLit(false));
            light(rat, TORCH);
            shine(lamp, new Light(5, "#ffffff", 1, true, true), null);
            assertThat(object(lamp).light().range()).isEqualTo(5);

            UUID cave = maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id();
            UUID guide = torchBearer(cave, TokenType.NPC);
            UUID hero = torchBearer(cave, TokenType.PC);
            refused(() -> tokens.copyTokens(gm, sessionId, mapId, Dtos.copyTokens(List.of(guide, hero), 70, 70)),
                    HttpStatus.BAD_REQUEST, full);
            assertThat(tokens.copyTokens(gm, sessionId, mapId, Dtos.copyTokens(List.of(hero), 70, 70)))
                    .singleElement().satisfies(event -> assertThat(event.token().light()).isNotNull());
        } finally {
            limitSettings.change(Map.of("lightsPerMap", 500L), null);
        }
    }

    private UUID torchBearer(UUID map, TokenType type) {
        UUID id = tokens.addToken(gm, sessionId, map,
                Dtos.addToken(type, "Bearer", null, 70, 70, "#00ff00", null, null)).token().id();
        tokens.setLight(gm, sessionId, map, new SetTokenLightCommand(id, TORCH));
        return id;
    }

    @Test
    void objectsFromAFileAreHeldToTheLimitsToo_allOrNone() {
        for (int i = 0; i < 9; i++) {
            lamp(1 + i, 1, TORCH);
        }
        String light = "\"light\":{\"range\":3,\"color\":\"#ffcc88\",\"intensity\":0.8,\"shadows\":true,\"lit\":true}";
        String lamp = "{\"name\":\"Lamp\",\"width\":1," + light + "}";
        String shade = "{\"name\":\"Shade\",\"width\":1,\"visionLimit\":0}";
        try {
            limitSettings.change(Map.of("lightsPerMap", 10L), null);
            refused(() -> importObjects(lamp, lamp), HttpStatus.BAD_REQUEST, "This map has 9 lights and can have at most 10");
            assertThat(map(gm).objects()).hasSize(9);
            importObjects(lamp);
            assertThat(map(gm).objects()).hasSize(10);

            limitSettings.change(Map.of("lightsTimesDarkness", 100L), null);
            refused(() -> importObjects(Collections.nCopies(11, shade).toArray(String[]::new)), HttpStatus.BAD_REQUEST,
                    "This map has 10 lights and 0 areas of darkness");
            importObjects(Collections.nCopies(10, shade).toArray(String[]::new));
            assertThat(map(gm).objects()).hasSize(20);
        } finally {
            limitSettings.change(Map.of("lightsPerMap", 500L, "lightsTimesDarkness", 10_000L), null);
        }
    }

    private void importObjects(String... objects) {
        objectImports.importObjects(gm, sessionId, mapId, "Lamps.objects.zip", new ByteArrayInputStream(
                ObjectsArchives.of("[" + String.join(",", objects) + "]")), 700, 700, false);
    }

    @Test
    void lightsAndDarknessAreLimitedTogetherToo() {
        for (int i = 0; i < 10; i++) {
            lamp(1 + i, 1, TORCH);
            shine(lamp(1 + i, 2, null), null, 1);
        }
        UUID plain = lamp(5, 5, null);
        limitSettings.change(Map.of("lightsTimesDarkness", 100L), null);
        try {
            String both = "This map has 10 lights and 10 areas of darkness. Remove some of either to add more";
            refused(() -> shine(plain, TORCH, null), HttpStatus.BAD_REQUEST, both);
            refused(() -> shine(plain, null, 1), HttpStatus.BAD_REQUEST, both);
            assertThat(object(plain).visionLimit()).isNull();
        } finally {
            limitSettings.change(Map.of("lightsTimesDarkness", 10_000L), null);
        }
    }

    /** Places are in squares. */
    private UUID lamp(double x, double y, Light light) {
        UUID id = objects.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Lamp", null, x * 70, y * 70, 1, 1, false, "#ffffff00", null)).object().id();
        shine(id, light, null);
        return id;
    }

    private void shine(UUID id, Light light, Integer darkness) {
        objects.updateObject(gm, sessionId, mapId, new UpdateObjectCommand(id, "Lamp", null, 1, 1, false, false, false,
                false, null, null, darkness, null, null, null, light));
    }

    private UUID pc(double x, double y, int vision) {
        UUID id = tokens.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.PC, "Alice", null, x * 70, y * 70,
                "#ff0000", player.participantId(), null)).token().id();
        tokens.setVision(gm, sessionId, mapId, Dtos.setVision(id, vision));
        return id;
    }

    private UUID npc(double x, double y) {
        UUID id = tokens.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.NPC, "Rat", null, x * 70, y * 70, "#00ff00", null, null)).token().id();
        tokens.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(id, true));
        return id;
    }

    private void dark(boolean dark) {
        maps.setLight(gm, sessionId, mapId, Dtos.lightSettings(dark, "#000000", false));
    }

    private void foggy() {
        maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(true));
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
    }

    private MapBoardDto map(ParticipantPrincipal as) {
        AwaitFog.done(fog);
        return board(snapshots, as, sessionId).maps().getFirst();
    }

    private MapObjectDto object(UUID id) {
        return map(gm).objects().stream().filter(o -> o.id().equals(id)).findFirst().orElseThrow();
    }

    private TokenDto token(UUID id) {
        return map(gm).tokens().stream().filter(t -> t.id().equals(id)).findFirst().orElseThrow();
    }

    private List<UUID> playerTokens() {
        return map(player).tokens().stream().map(TokenDto::id).toList();
    }

    // ---- the settings ----

    @Test
    void anObjectShines_itsCopyToo_andDarknessDoesNot() {
        UUID id = lamp(5, 5, new Light(3.14, "#FFCC88", 0.777, false, true));
        assertThat(object(id).light()).isEqualTo(new Light(3.1, "#ffcc88", 0.78, false, true));

        UUID copy = objects.duplicateObject(gm, sessionId, mapId, new DuplicateObjectCommand(id, null)).getFirst()
                .object().id();
        assertThat(object(copy).light()).isEqualTo(object(id).light());

        shine(id, TORCH, 2);
        assertThat(object(id).light()).isNull();
        shine(id, null, null);
        assertThat(object(id).light()).isNull();
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', textBlock = """
            0.4 | #ffffff | 1   | must reach between
            31  | #ffffff | 1   | must reach between
            NaN | #ffffff | 1   | must reach between
            3   | red     | 1   | Light color
            3   |         | 1   | Light color
            3   | #ffffff | 1.1 | Brightness
            3   | #ffffff | 0   | Brightness
            """)
    void aLightThatCannotBeIsRefused(double range, String color, double intensity, String why) {
        UUID id = lamp(5, 5, null);
        Light light = new Light(range, color, intensity, true, true);
        assertThatThrownBy(() -> shine(id, light, null)).hasMessageContaining(why);
        UUID pc = pc(1, 1, 6);
        assertThatThrownBy(() -> tokens.setLight(gm, sessionId, mapId, new SetTokenLightCommand(pc, light)))
                .hasMessageContaining(why);
    }

    @Test
    void theGmAndThePlayerOfAPcLightItsTorch_andNobodyElseDoes() {
        UUID pc = pc(1, 1, 6);
        tokens.setLight(player, sessionId, mapId, new SetTokenLightCommand(pc, TORCH));
        assertThat(token(pc).light()).isEqualTo(TORCH);
        tokens.setLight(gm, sessionId, mapId, new SetTokenLightCommand(pc, null));
        assertThat(token(pc).light()).isNull();

        UUID npc = npc(3, 3);
        maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(true));
        refused(() -> tokens.setLight(player, sessionId, mapId, new SetTokenLightCommand(npc, TORCH)),
                HttpStatus.FORBIDDEN, "may not light");
        assertThatThrownBy(() -> tokens.setLight(gm, sessionId, mapId, new SetTokenLightCommand(null, TORCH)))
                .hasMessageContaining("Token id");
    }

    @Test
    void darkSightIsSetWithVision_andKeptWhenLeftOut_andComesAlongToAnotherMap() {
        UUID pc = pc(1, 1, 6);
        tokens.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 6, 4));
        tokens.setVision(gm, sessionId, mapId, Dtos.setVision(pc, 8));
        tokens.setLight(gm, sessionId, mapId, new SetTokenLightCommand(pc, TORCH));
        assertThat(token(pc).darkSight()).isEqualTo(4);
        assertThatThrownBy(() -> tokens.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 6, 31)))
                .hasMessageContaining("Dark sight");

        UUID second = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();
        TokenDto copy = tokens.copyTokens(gm, sessionId, second, Dtos.copyTokens(List.of(pc), 35, 35)).getFirst()
                .token();
        assertThat(copy.darkSight()).isEqualTo(4);
        assertThat(copy.light()).isEqualTo(TORCH);
    }

    @Test
    void theGmSetsTheMapsLight() {
        maps.setLight(gm, sessionId, mapId, Dtos.lightSettings(true, "#AABBCC", true));
        assertThat(map(gm).dark()).isTrue();
        assertThat(map(gm).ambientLight()).isEqualTo("#aabbcc");
        assertThat(map(gm).bakedLighting()).isTrue();

        refused(() -> maps.setLight(player, sessionId, mapId, Dtos.lightSettings(true, "#000000", false)),
                HttpStatus.FORBIDDEN, "Only the game master");
        assertThatThrownBy(() -> maps.setLight(gm, sessionId, mapId, Dtos.lightSettings(true, "dim", false)))
                .hasMessageContaining("Ambient light");
        assertThatThrownBy(() -> maps.setLight(gm, sessionId, mapId, null)).hasMessageContaining("required");
    }

    // ---- what the players see ----

    @Test
    void onADarkMapThePlayersSeeTheNpcThatIsLit() {
        UUID pc = pc(2, 5, 12);
        UUID near = npc(4, 5);
        UUID lit = npc(9, 5);
        lamp(9, 5, TORCH);
        foggy();
        assertThat(playerTokens()).contains(pc, near, lit);

        dark(true);
        assertThat(playerTokens()).contains(pc, lit).doesNotContain(near);

        tokens.setLight(player, sessionId, mapId, new SetTokenLightCommand(pc, TORCH));
        assertThat(playerTokens()).contains(near, lit);

        dark(false);
        assertThat(playerTokens()).contains(near, lit);
    }

    @Test
    void aLightPutOut_orTakenAway_isDarkAtOnce_evenThatOfAHiddenObject() {
        pc(2, 5, 12);
        UUID lit = npc(9, 5);
        UUID lamp = lamp(9, 5, TORCH);
        foggy();
        dark(true);
        assertThat(playerTokens()).contains(lit);

        shine(lamp, new Light(3, "#ffcc88", 0.8, true, false), null);
        assertThat(playerTokens()).doesNotContain(lit);
        shine(lamp, TORCH, null);
        assertThat(playerTokens()).contains(lit);
        objects.removeObject(gm, sessionId, mapId, new RemoveObjectCommand(lamp, null));
        assertThat(playerTokens()).doesNotContain(lit);
    }

    @Test
    void anNpcWithATorchIsSeenComing() {
        pc(2, 5, 12);
        UUID guard = npc(20, 15);
        tokens.setLight(gm, sessionId, mapId, new SetTokenLightCommand(guard, TORCH));
        foggy();
        dark(true);
        assertThat(playerTokens()).doesNotContain(guard);

        tokens.moveToken(gm, sessionId, mapId, new MoveTokenCommand(guard, 8 * 70, 5 * 70, null, true));

        assertThat(playerTokens()).contains(guard);
    }

    @ParameterizedTest
    @CsvSource({"'#000000',25,false", "'#39456b',25,true", "'#39456b',30,false", "'#ffffff',100,true", "'#000000',0,true"})
    void inEnoughAmbientLightAPcSeesHalfItsVisionWithoutLights(String ambient, int from, boolean sees) {
        pc(2, 5, 9);
        UUID within = npc(6, 5);
        UUID beyond = npc(9, 5);
        foggy();
        maps.setLight(gm, sessionId, mapId, new LightSettings(true, ambient, false, from));

        assertThat(playerTokens().contains(within)).isEqualTo(sees);
        assertThat(playerTokens()).doesNotContain(beyond);
        String preview = snapshots.previewMap(gm, sessionId, mapId, 20 * 70, 15 * 70).fog().visible();
        assertThat(preview.equals(map(player).fog().visible())).as("the preview PC sees no more").isEqualTo(!sees);
    }

    @Test
    void darkSightThatReachesFurtherThanTheAmbientLightCounts() {
        UUID pc = pc(2, 5, 9);
        tokens.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 9, 8));
        UUID beyond = npc(9, 5);
        foggy();
        maps.setLight(gm, sessionId, mapId, new LightSettings(true, "#ffffff", false, 25));

        assertThat(playerTokens()).contains(beyond);
    }

    @Test
    void theLightToSeeByIsKeptWhenLeftOut_andIsAPercentage() {
        maps.setLight(gm, sessionId, mapId, new LightSettings(true, "#000000", false, 60));
        maps.setLight(gm, sessionId, mapId, Dtos.lightSettings(true, "#010101", false));
        assertThat(map(gm).ambientSight()).isEqualTo(60);
        for (int wrong : new int[]{-1, 101}) {
            assertThatThrownBy(() -> maps.setLight(gm, sessionId, mapId,
                    new LightSettings(true, "#000000", false, wrong))).hasMessageContaining("light to see by");
        }
    }

    /** The cell of a fog's bitmap at ({@code x}, {@code y}), in squares. */
    private static boolean at(FogDto fog, String cells, double x, double y) {
        int cell = (int) ((y * 70 - fog.originY()) / fog.cellSize()) * fog.cols()
                + (int) ((x * 70 - fog.originX()) / fog.cellSize());
        return BitSet.valueOf(Base64.getDecoder().decode(cells)).get(cell);
    }

    @Test
    void theFogTellsWhatIsSeenWithoutLight_andKeepsItWithWhatIsSeen() {
        lamp(9, 5, TORCH);
        UUID pc = pc(2, 5, 12);
        tokens.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 12, 2));
        foggy();
        assertThat(map(player).fog().dim()).as("not a dark map").isNull();
        dark(true);

        FogDto fog = map(player).fog();

        assertThat(at(fog, fog.dim(), 3, 5)).isTrue();
        assertThat(at(fog, fog.dim(), 9, 5)).as("lit").isFalse();
        assertThat(at(fog, fog.visible(), 9, 5)).isTrue();

        // The GM works the fog out by hand: a PC that moves changes neither what is seen nor how.
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
        tokens.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 2 * 70, 9 * 70, null, true));
        FogDto after = map(player).fog();
        assertThat(after.visible()).isEqualTo(fog.visible());
        assertThat(after.dim()).isEqualTo(fog.dim());
        MapBoardDto preview = snapshots.previewMap(gm, sessionId, mapId, 9 * 70, 5 * 70);
        assertThat(at(preview.fog(), preview.fog().dim(), 3, 5)).isTrue();

        // Both stay where they are on the board when it grows.
        maps.resizeMap(gm, sessionId, mapId, new ResizeMapCommand(2, 1, 0, 0));
        FogDto larger = map(player).fog();
        assertThat(at(larger, larger.dim(), 3, 5)).isTrue();
        assertThat(at(larger, larger.dim(), 9, 5)).isFalse();
        assertThat(at(larger, larger.visible(), 9, 5)).isTrue();
    }

    @Test
    void thePreviewPcSeesWhatIsLit_andNothingIsKept() {
        lamp(9, 5, TORCH);
        foggy();
        dark(true);
        MapBoardDto preview = snapshots.previewMap(gm, sessionId, mapId, 5 * 70, 5 * 70);

        assertThat(preview.fog().visible()).isNotEmpty();
        assertThat(preview.glows()).hasSize(1);
        assertThat(map(player).fog().visible()).isEmpty();
        assertThat(map(player).glows()).isEmpty();
    }

    // ---- where the light shines ----

    @Test
    void theGmGetsEveryGlow_thePlayersThoseOnWhatTheyHaveExplored() {
        lamp(9, 5, TORCH);
        lamp(22, 15, TORCH);
        lamp(5, 15, new Light(3, "#ffffff", 1, true, false));
        assertThat(map(gm).glows()).as("not dark").isEmpty();
        pc(2, 5, 12);
        foggy();
        dark(true);

        assertThat(map(gm).glows()).hasSize(2).first().satisfies(glow -> {
            assertThat(glow.x()).isEqualTo(9 * 70);
            assertThat(glow.radius()).isEqualTo(3 * 70);
            assertThat(glow.color()).isEqualTo("#ffcc88");
            assertThat(glow.intensity()).isEqualTo(0.8);
        });
        assertThat(map(player).glows()).singleElement().extracting(GlowDto::x).isEqualTo(9.0 * 70);
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(false, false));
        assertThat(map(player).glows()).as("no fog").hasSize(2);

        maps.setLight(gm, sessionId, mapId, Dtos.lightSettings(true, "#000000", true));
        assertThat(map(gm).glows()).as("painted in the picture").isEmpty();
    }

    @Test
    void aChangeOfTheLightIsSent_toEachWhatTheyMayKnow_andOnlyWhenItChanged() {
        pc(2, 5, 12);
        foggy();
        dark(true);
        sentGlows(); // whatever came of setting up

        lamp(22, 15, TORCH);
        assertThat(sentGlows()).singleElement().satisfies(changed -> {
            assertThat(changed.gm().glows()).hasSize(1);
            assertThat(changed.players()).as("unexplored").isNull();
        });

        walls.addWall(gm, sessionId, mapId, Dtos.addWall(0, 0, 70, 0, WallKind.WALL));
        assertThat(sentGlows()).as("a wall out of its reach").isEmpty();
        walls.addWall(gm, sessionId, mapId, Dtos.addWall(21 * 70, 14 * 70, 21 * 70, 16 * 70, WallKind.WALL));
        assertThat(sentGlows()).hasSize(1);

        dark(false);
        assertThat(sentGlows()).singleElement().extracting(changed -> changed.gm().glows()).isEqualTo(List.of());
    }

    @Test
    void whatIsSentIsTheLightTheSnapshotsGive_allOfItToTheGm_theExploredPartToThePlayers() {
        pc(2, 5, 12);
        foggy();
        dark(true);
        sentGlows();

        lamp(13, 5, TORCH); // the PC sees some of its light, not all
        List<FogChanged> sent = sentGlows();
        List<GlowDto> gmGlows = sent.reversed().stream().map(FogChanged::gm).filter(LightTests::isGlows)
                .findFirst().orElseThrow().glows();
        List<GlowDto> playerGlows = sent.reversed().stream().map(FogChanged::players).filter(LightTests::isGlows)
                .findFirst().orElseThrow().glows();

        assertThat(gmGlows).singleElement().isEqualTo(map(gm).glows().getFirst());
        assertThat(playerGlows).singleElement().isEqualTo(map(player).glows().getFirst());
        assertThat(lit(playerGlows.getFirst())).as("cut to what the players have explored")
                .isNotEmpty().isSubsetOf(lit(gmGlows.getFirst())).hasSizeLessThan(lit(gmGlows.getFirst()).size());
    }

    /**
     * A lamp far down the hall a PC looks along, which also shines through an opening into a room nobody has seen: the
     * players get the light on the cells they have explored, in a box no larger than those. A wall in that room is not told
     * by any of it.
     */
    @Test
    void thePlayersLightTellsNothingOfWhereNobodyHasBeen() {
        walls.addWall(gm, sessionId, mapId, Dtos.addWall(0, 7 * 70, 11 * 70, 7 * 70, WallKind.WALL));
        walls.addWall(gm, sessionId, mapId, Dtos.addWall(13 * 70, 7 * 70, 24 * 70, 7 * 70, WallKind.WALL));
        pc(2, 5, 9);
        lamp(12, 6, new Light(6, "#ffcc88", 0.8, true, true));
        foggy();
        dark(true);
        MapBoardDto before = map(player);
        List<GlowDto> gmBefore = map(gm).glows();
        assertThat(before.glows()).singleElement().satisfies(glow -> {
            FogDto known = before.fog();
            BitSet explored = BitSet.valueOf(Base64.getDecoder().decode(known.explored()));
            Set<Cell> cells = lit(glow);
            assertThat(cells).allMatch(cell -> explored.get((cell.y() - known.originY()) / known.cellSize() * known.cols()
                    + (cell.x() - known.originX()) / known.cellSize()));
            assertThat(glow.left()).isEqualTo(cells.stream().mapToInt(Cell::x).min().orElseThrow());
            assertThat(glow.left() + (glow.cols() - 1) * glow.cellSize())
                    .isEqualTo(cells.stream().mapToInt(Cell::x).max().orElseThrow());
            assertThat(glow.top()).isEqualTo(cells.stream().mapToInt(Cell::y).min().orElseThrow());
            assertThat(glow.top() + (glow.rows() - 1) * glow.cellSize())
                    .isEqualTo(cells.stream().mapToInt(Cell::y).max().orElseThrow());
        });

        walls.addWall(gm, sessionId, mapId, Dtos.addWall(9 * 70, 9 * 70, 15 * 70, 9 * 70, WallKind.WALL));
        AwaitFog.done(fog);
        assertThat(map(gm).glows()).as("the wall stops the light").isNotEqualTo(gmBefore);

        MapBoardDto after = map(player);
        assertThat(after.glows()).isEqualTo(before.glows());
        assertThat(after.fog()).isEqualTo(before.fog());
    }

    /** Two rooms with an opening between them, a PC that sees five squares in the left one, and the map dark and foggy. */
    private UUID pcBesideAnotherRoom() {
        walls.addWall(gm, sessionId, mapId, Dtos.addWall(8 * 70, 0, 8 * 70, 5 * 70, WallKind.WALL));
        walls.addWall(gm, sessionId, mapId, Dtos.addWall(8 * 70, 7 * 70, 8 * 70, 17 * 70, WallKind.WALL));
        UUID pc = pc(4.5, 6, 5);
        tokens.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 5, 5));
        foggy();
        dark(true);
        return pc;
    }

    private void light(UUID token, Light light) {
        tokens.setLight(gm, sessionId, mapId, new SetTokenLightCommand(token, light));
    }

    /** Fades from where it stands. */
    private static void fadesFrom(GlowDto glow, double x, double y) {
        assertThat(glow.x()).isCloseTo(x * 70, within(0.01));
        assertThat(glow.y()).isCloseTo(y * 70, within(0.01));
        assertThat(glow.intensity()).isEqualTo(0.8);
    }

    /** As bright on all of its cells, with nothing in it but them, the color and half the brightness. */
    private static void isEven(GlowDto glow) {
        double width = glow.cols() * glow.cellSize();
        double height = glow.rows() * glow.cellSize();
        assertThat(glow).isEqualTo(new GlowDto(glow.left() + width / 2, glow.top() + height / 2,
                100 * Math.max(width, height), "#ffcc88", 0.4, glow.left(), glow.top(), glow.cellSize(), glow.cols(),
                glow.rows(), glow.cells(), glow.runs()));
    }

    @Test
    void aLightFromWhereNobodyHasBeenIsEven_andFadesFromItsPlaceOnceTheGroundThereIsKnown() {
        UUID pc = pcBesideAnotherRoom();
        lamp(12, 6, new Light(6, "#ffcc88", 0.8, true, true));

        assertThat(map(player).glows()).singleElement().satisfies(LightTests::isEven);
        assertThat(map(gm).glows()).singleElement().satisfies(glow -> fadesFrom(glow, 12, 6));

        tokens.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 9 * 70, 6 * 70, null, true));
        assertThat(map(player).glows()).singleElement().satisfies(glow -> fadesFrom(glow, 12, 6));

        tokens.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 2 * 70, 12 * 70, null, true));
        assertThat(map(player).glows()).as("a lamp they know, while they look away").singleElement()
                .satisfies(glow -> fadesFrom(glow, 12, 6));
    }

    @Test
    void anNpcsLightShowsWhereThePcsSeeIt_notWhereTheyHaveBeen() {
        UUID pc = pcBesideAnotherRoom();
        UUID guard = npc(3, 6);
        tokens.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(guard, false));
        light(guard, TORCH);
        assertThat(map(player).glows()).as("in view").singleElement().satisfies(glow -> fadesFrom(glow, 3, 6));

        tokens.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 5, 0));
        tokens.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 20 * 70, 6 * 70, null, true));
        sentGlows();
        assertThat(map(player).glows()).as("where they were").isEmpty();
        assertThat(map(gm).glows()).hasSize(1);

        tokens.moveToken(gm, sessionId, mapId, new MoveTokenCommand(guard, 4 * 70, 6 * 70, null, true));
        assertThat(sentGlows()).isNotEmpty().allSatisfy(changed -> assertThat(changed.players()).isNull());
    }

    @Test
    void aPcsLightAlwaysFadesFromThePc() {
        pcBesideAnotherRoom();
        UUID scout = pc(12, 6, 0);
        light(scout, new Light(6, "#ffcc88", 0.8, true, true));

        assertThat(map(player).glows()).singleElement().satisfies(glow -> fadesFrom(glow, 12, 6));
    }

    /**
     * The one wall runs through the cells from 560 to 574 px across, right of their middles, which the PC sees; the other
     * through those from 560 to 574 px down, whose middles are behind it.
     */
    @Test
    void aLampOnAWallLightsItsOwnSideOfItAlone() {
        walls.addWall(gm, sessionId, mapId, Dtos.addWall(570, 0, 570, 17 * 70, WallKind.WALL));
        walls.addWall(gm, sessionId, mapId, Dtos.addWall(0, 563, 570, 563, WallKind.WALL));
        tokens.setVision(gm, sessionId, mapId, new SetVisionCommand(pc(5, 6, 5), 5, 5));
        foggy();
        dark(true);

        lamp(571 / 70.0, 6, TORCH);
        FogDto known = map(player).fog();
        assertThat(at(known, known.explored(), 571 / 70.0, 6)).as("its cell, from the other side").isTrue();
        assertThat(map(player).glows()).as("behind the wall").isEmpty();

        lamp(5, 562 / 70.0, TORCH);
        assertThat(at(known, known.explored(), 5, 562 / 70.0)).as("its cell").isFalse();
        assertThat(map(player).glows()).singleElement().satisfies(glow -> fadesFrom(glow, 5, 562 / 70.0));
    }

    @Test
    void aLightThatWallsDoNotStopIsEvenOnTheOtherSideOfOne() {
        walls.addWall(gm, sessionId, mapId, Dtos.addWall(8 * 70, 0, 8 * 70, 17 * 70, WallKind.WALL));
        tokens.setVision(gm, sessionId, mapId, new SetVisionCommand(pc(5, 6, 5), 5, 5));
        foggy();
        dark(true);
        UUID lamp = lamp(8.1, 6, new Light(3, "#ffcc88", 0.8, false, true));
        assertThat(map(player).glows()).singleElement().satisfies(LightTests::isEven);

        objects.removeObject(gm, sessionId, mapId, new RemoveObjectCommand(lamp, null));
        lamp(7.9, 6, new Light(3, "#ffcc88", 0.8, false, true));
        assertThat(map(player).glows()).singleElement().satisfies(glow -> fadesFrom(glow, 7.9, 6));
    }

    /** The cell of the PC at the wall, from 560 to 574 px, is known, though its middle is on the lamp's side. */
    @Test
    void aLightThatWallsDoNotStopIsEvenBehindTheWallThatAPcStandsAt() {
        walls.addWall(gm, sessionId, mapId, Dtos.addWall(566, 0, 566, 17 * 70, WallKind.WALL));
        tokens.setVision(gm, sessionId, mapId, new SetVisionCommand(pc(565 / 70.0, 6.1, 5), 5, 5));
        foggy();
        dark(true);

        lamp(590 / 70.0, 6.1, new Light(3, "#ffcc88", 0.8, false, true));

        assertThat(at(map(player).fog(), map(player).fog().explored(), 567 / 70.0, 6.1)).isTrue();
        assertThat(map(player).glows()).singleElement().satisfies(LightTests::isEven);
    }

    /** Pillars in every other cell leave the light in many short runs, which are longer to write than the cells. */
    @Test
    void theCellsAreSentAsTheyAreWhenTheirRunsAreLonger() {
        dark(true);
        for (int i = 0; i < 60; i++) {
            double angle = 2 * Math.PI * i / 60;
            double x = 840 + 60 * Math.cos(angle);
            double y = 560 + 60 * Math.sin(angle);
            walls.addWall(gm, sessionId, mapId, Dtos.addWall(x - 2 * Math.sin(angle), y + 2 * Math.cos(angle),
                    x + 2 * Math.sin(angle), y - 2 * Math.cos(angle), WallKind.WALL));
        }
        lamp(12, 8, new Light(8, "#ffcc88", 0.8, true, true));
        lamp(3, 14, TORCH);

        assertThat(map(gm).glows()).hasSize(2).anySatisfy(glow -> {
            assertThat(glow.runs()).as("in rays").isNull();
            assertThat(lit(glow)).hasSizeGreaterThan(1_000);
        }).anySatisfy(glow -> assertThat(glow.cells()).as("a plain torch").isNull());
    }

    /** Makes the board 200 squares across, so that its fog cells are larger. */
    private void enlarge() {
        MapBoardDto small = map(gm);
        maps.resizeMap(gm, sessionId, mapId, new ResizeMapCommand(0, 0, 200 - small.worldWidth() / 70,
                200 - small.worldHeight() / 70));
    }

    /**
     * The cells are 47 pixels wide, and the wall runs right of the middle of those from 564 to 611, which the PC sees: a
     * lamp behind it stands in one of them, 21 pixels from that middle.
     */
    @Test
    void aLightThatWallsDoNotStopIsEvenBehindAWallThroughItsOwnCellOnALargeMap() {
        enlarge();
        walls.addWall(gm, sessionId, mapId, Dtos.addWall(600, 0, 600, 17 * 70, WallKind.WALL));
        tokens.setVision(gm, sessionId, mapId, new SetVisionCommand(pc(5, 6, 5), 5, 5));
        foggy();
        dark(true);
        FogDto known = map(player).fog();
        assertThat(known.cellSize()).isEqualTo(47);
        assertThat(at(known, known.explored(), 609 / 70.0, 6)).as("the lamp's cell, from the other side").isTrue();

        UUID behind = lamp(609 / 70.0, 6, new Light(3, "#ffcc88", 0.8, false, true));
        assertThat(map(player).glows()).singleElement().satisfies(LightTests::isEven);

        objects.removeObject(gm, sessionId, mapId, new RemoveObjectCommand(behind, null));
        lamp(568 / 70.0, 6, new Light(3, "#ffcc88", 0.8, false, true));
        assertThat(map(player).glows()).as("on this side, 20 pixels from the middle").singleElement()
                .satisfies(glow -> fadesFrom(glow, 568 / 70.0, 6));
    }

    @Test
    void theOrderOfTheLightsTellsNotWhichIsATorch() {
        pc(5, 6, 12);
        foggy();
        dark(true);
        lamp(8, 5, TORCH);
        UUID torch = npc(3, 5);
        light(torch, TORCH);
        List<Double> places = map(player).glows().stream().map(GlowDto::x).toList();

        lamp(3, 5, TORCH);
        light(torch, null);
        assertThat(places).containsExactly(3.0 * 70, 8.0 * 70);
        assertThat(map(player).glows()).extracting(GlowDto::x).as("lamps both").isEqualTo(places);
    }

    /** The lamp is a square beyond what the PC sees. */
    @Test
    void theGroundBesideALightIsAsNearOnALargeMap() {
        enlarge();
        tokens.setVision(gm, sessionId, mapId, new SetVisionCommand(pc(5, 6, 5), 5, 5));
        foggy();
        dark(true);
        assertThat(map(gm).fog().cellSize()).isGreaterThan(40);

        lamp(11, 6, TORCH);

        assertThat(map(player).glows()).singleElement().satisfies(LightTests::isEven);
    }

    @Test
    void aLampBesideTheBoardFadesFromThereForTheGm_andWithoutFog() {
        dark(true);
        maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(true));
        lamp(-1, 6, TORCH);

        assertThat(map(gm).glows()).singleElement().satisfies(glow -> fadesFrom(glow, -1, 6));
        assertThat(map(player).glows()).singleElement().satisfies(glow -> fadesFrom(glow, -1, 6));
    }

    @Test
    void boardsAreToldOfNoLight_whenNothingWasSentSinceTheServerStarted() {
        lamp(9, 5, TORCH);
        dark(true);
        sentGlows();
        lights.forget(List.of(mapId)); // as after a restart

        maps.setLight(gm, sessionId, mapId, Dtos.lightSettings(true, "#000000", true));

        assertThat(sentGlows()).singleElement().satisfies(changed -> {
            assertThat(changed.gm().glows()).isEmpty();
            assertThat(changed.players().glows()).isEmpty();
        });
    }

    /** The corner of a cell that is lit. */
    private record Cell(int x, int y) {
    }

    private static Set<Cell> lit(GlowDto glow) {
        return PatchRuns.cellsOf(glow).stream()
                .mapToObj(i -> new Cell(glow.left() + i % glow.cols() * glow.cellSize(),
                        glow.top() + i / glow.cols() * glow.cellSize())).collect(Collectors.toSet());
    }

    /** The glow updates sent since the last call, once all is done. */
    private List<FogChanged> sentGlows() {
        AwaitFog.done(fog);
        await().atMost(Duration.ofSeconds(10)).until(lights::updatesDone);
        List<FogChanged> sent = recorder.changes.stream()
                .filter(changed -> changed.sessionId().equals(sessionId))
                .filter(changed -> isGlows(changed.gm()) || isGlows(changed.players())).toList();
        recorder.changes.clear();
        return sent;
    }

    private static boolean isGlows(BoardEvent event) {
        return event != null && event.type() == EventType.GLOWS_UPDATED;
    }

    // ---- archives ----

    @Test
    void lightComesBackWithTheCampaign() throws IOException {
        lamp(9, 5, TORCH);
        UUID pc = pc(2, 5, 12);
        tokens.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 12, 3));
        tokens.setLight(gm, sessionId, mapId, new SetTokenLightCommand(pc, TORCH));
        foggy();
        dark(true);
        String visible = map(gm).fog().visible();
        String dim = map(gm).fog().dim();
        List<GlowDto> glows = map(gm).glows();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        archives.export(sessionId, out);

        SessionInfo copy = archives.importArchive(new ByteArrayInputStream(out.toByteArray()), "Morgan", null);

        MapBoardDto map = board(snapshots, new ParticipantPrincipal(copy.participantId(), copy.sessionId(), Role.GM),
                copy.sessionId()).maps().getFirst();
        assertThat(map.dark()).isTrue();
        assertThat(map.ambientLight()).isEqualTo("#000000");
        assertThat(map.ambientSight()).isEqualTo(25);
        assertThat(map.objects()).singleElement().extracting(MapObjectDto::light).isEqualTo(TORCH);
        assertThat(map.tokens()).singleElement().satisfies(token -> {
            assertThat(token.light()).isEqualTo(TORCH);
            assertThat(token.darkSight()).isEqualTo(3);
        });
        assertThat(map.fog().visible()).isEqualTo(visible).isNotEmpty();
        assertThat(map.fog().dim()).isEqualTo(dim).isNotEmpty().isNotEqualTo(visible);
        assertThat(map.glows()).isEqualTo(glows).hasSize(2);
    }

    @Test
    void anObjectsZipMayHoldLight() {
        objectImports.importObjects(gm, sessionId, mapId, "Lamps.zip", new ByteArrayInputStream(ObjectsArchives.of(
                "[{\"name\":\"Lamp\",\"width\":1,\"height\":1,\"light\":{\"range\":4,\"color\":\"#ffeeaa\","
                        + "\"intensity\":0.5,\"shadows\":true,\"lit\":true}},"
                        + "{\"name\":\"Chest\",\"width\":1,\"height\":1}]")), 350, 350, false);

        assertThat(map(gm).objects()).filteredOn(o -> o.name().equals("Lamp")).singleElement()
                .extracting(MapObjectDto::light).isEqualTo(new Light(4, "#ffeeaa", 0.5, true, true));
        assertThat(map(gm).objects()).filteredOn(o -> o.name().equals("Chest")).singleElement()
                .extracting(MapObjectDto::light).isNull();
    }
}
