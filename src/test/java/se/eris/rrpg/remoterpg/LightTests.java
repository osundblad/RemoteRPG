package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.context.event.EventListener;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CopyTokensCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.DuplicateObjectCommand;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.GlowDto;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.LightSettings;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RemoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetTokenLightCommand;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.UpdateObjectCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.FogChanged;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.LightService;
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
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;

/** Objects that shine, tokens that carry a light, and what the players get of a dark map. */
@Import({TestcontainersConfiguration.class, LightTests.Recorder.class})
@SpringBootTest
class LightTests {

    /** The fog and light changes sent, from whichever thread. */
    @TestConfiguration
    static class Recorder {
        final List<FogChanged> changes = new CopyOnWriteArrayList<>();

        @EventListener
        void on(FogChanged changed) {
            changes.add(changed);
        }
    }

    private static final Light TORCH = new Light(3, "#ffcc88", 0.8, true, true);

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
    Recorder recorder;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Dungeon", "GM"));
        sessionId = info.sessionId();
        gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
        SessionInfo joined = members.join(new JoinSessionRequest(info.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(joined.participantId(), sessionId, Role.PLAYER);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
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
        UUID id = tokens.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.PC, "Alice", null, x * 70, y * 70,
                "#ff0000", player.participantId(), null)).token().id();
        tokens.setVision(gm, sessionId, mapId, new SetVisionCommand(id, vision));
        return id;
    }

    private UUID npc(double x, double y) {
        UUID id = tokens.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.NPC, "Rat", null, x * 70, y * 70, "#00ff00", null, null)).token().id();
        tokens.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(id, true));
        return id;
    }

    private void dark(boolean dark) {
        maps.setLight(gm, sessionId, mapId, new LightSettings(dark, "#000000", false));
    }

    private void foggy() {
        maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(true));
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
    }

    private MapBoardDto map(ParticipantPrincipal as) {
        AwaitFog.done(fog);
        return snapshots.snapshot(as, sessionId).maps().getFirst();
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
        assertThatThrownBy(() -> tokens.setLight(player, sessionId, mapId, new SetTokenLightCommand(npc, TORCH)))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> tokens.setLight(gm, sessionId, mapId, new SetTokenLightCommand(null, TORCH)))
                .hasMessageContaining("Token id");
    }

    @Test
    void darkSightIsSetWithVision_andKeptWhenLeftOut_andComesAlongToAnotherMap() {
        UUID pc = pc(1, 1, 6);
        tokens.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 6, 4));
        tokens.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 8));
        tokens.setLight(gm, sessionId, mapId, new SetTokenLightCommand(pc, TORCH));
        assertThat(token(pc).darkSight()).isEqualTo(4);
        assertThatThrownBy(() -> tokens.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 6, 31)))
                .hasMessageContaining("Dark sight");

        UUID second = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();
        TokenDto copy = tokens.copyTokens(gm, sessionId, second, new CopyTokensCommand(List.of(pc), 35, 35)).getFirst()
                .token();
        assertThat(copy.darkSight()).isEqualTo(4);
        assertThat(copy.light()).isEqualTo(TORCH);
    }

    @Test
    void theGmSetsTheMapsLight() {
        maps.setLight(gm, sessionId, mapId, new LightSettings(true, "#AABBCC", true));
        assertThat(map(gm).dark()).isTrue();
        assertThat(map(gm).ambientLight()).isEqualTo("#aabbcc");
        assertThat(map(gm).bakedLighting()).isTrue();

        assertThatThrownBy(() -> maps.setLight(player, sessionId, mapId, new LightSettings(true, "#000000", false)))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> maps.setLight(gm, sessionId, mapId, new LightSettings(true, "dim", false)))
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
        assertThat(map(player).fog().litSight()).isNotEmpty();

        tokens.setLight(player, sessionId, mapId, new SetTokenLightCommand(pc, TORCH));
        assertThat(playerTokens()).contains(near, lit);

        dark(false);
        assertThat(playerTokens()).contains(near, lit);
        assertThat(map(player).fog().litSight()).isNull();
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
        maps.setLight(gm, sessionId, mapId, new LightSettings(true, "#010101", false));
        assertThat(map(gm).ambientSight()).isEqualTo(60);
        for (int wrong : new int[]{-1, 101}) {
            assertThatThrownBy(() -> maps.setLight(gm, sessionId, mapId,
                    new LightSettings(true, "#000000", false, wrong))).hasMessageContaining("light to see by");
        }
    }

    @Test
    void thePreviewPcSeesWhatIsLit_andNothingIsKept() {
        lamp(9, 5, TORCH);
        foggy();
        dark(true);
        MapBoardDto preview = snapshots.previewMap(gm, sessionId, mapId, 5 * 70, 5 * 70);

        assertThat(preview.fog().visible()).isNotEmpty();
        assertThat(preview.fog().litSight()).isNotEmpty();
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

        maps.setLight(gm, sessionId, mapId, new LightSettings(true, "#000000", true));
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

        walls.addWall(gm, sessionId, mapId, new AddWallCommand(0, 0, 70, 0, WallKind.WALL));
        assertThat(sentGlows()).as("a wall out of its reach").isEmpty();
        walls.addWall(gm, sessionId, mapId, new AddWallCommand(21 * 70, 14 * 70, 21 * 70, 16 * 70, WallKind.WALL));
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

        lamp(9, 5, TORCH);
        List<FogChanged> sent = sentGlows();
        List<GlowDto> gmGlows = sent.reversed().stream().map(FogChanged::gm).filter(LightTests::isGlows)
                .findFirst().orElseThrow().glows();
        List<GlowDto> playerGlows = sent.reversed().stream().map(FogChanged::players).filter(LightTests::isGlows)
                .findFirst().orElseThrow().glows();

        assertThat(gmGlows).singleElement().isEqualTo(map(gm).glows().getFirst());
        assertThat(playerGlows).singleElement().isEqualTo(map(player).glows().getFirst());
        assertThat(playerGlows.getFirst().polygon()).as("cut short at what the players have explored")
                .isNotEqualTo(gmGlows.getFirst().polygon());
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
        String lit = map(gm).fog().litSight();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        archives.export(sessionId, out);

        SessionInfo copy = archives.importArchive(new ByteArrayInputStream(out.toByteArray()), "Morgan", null);

        MapBoardDto map = snapshots.snapshot(new ParticipantPrincipal(copy.participantId(), copy.sessionId(), Role.GM),
                copy.sessionId()).maps().getFirst();
        assertThat(map.dark()).isTrue();
        assertThat(map.ambientLight()).isEqualTo("#000000");
        assertThat(map.ambientSight()).isEqualTo(25);
        assertThat(map.objects()).singleElement().extracting(MapObjectDto::light).isEqualTo(TORCH);
        assertThat(map.tokens()).singleElement().satisfies(token -> {
            assertThat(token.light()).isEqualTo(TORCH);
            assertThat(token.darkSight()).isEqualTo(3);
        });
        assertThat(map.fog().litSight()).isEqualTo(lit).isNotEmpty();
        assertThat(map.glows()).hasSize(2);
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
