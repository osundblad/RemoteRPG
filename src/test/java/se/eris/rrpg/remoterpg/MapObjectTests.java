package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.event.ApplicationEvents;
import org.springframework.test.context.event.RecordApplicationEvents;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.DuplicateObjectCommand;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.FogUpdate;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.MoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RemoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.ReorderObjectsCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.UpdateObjectCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.service.FogChanged;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Pictures on a map: hidden until revealed, nameless for players, and moved by players only when allowed. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@RecordApplicationEvents
class MapObjectTests {

    @Autowired
    ApplicationEvents events;
    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    ObjectCommands objectCommands;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    MapService maps;
    @Autowired
    ImageService images;
    @Autowired
    PlayerFilter filter;
    @Autowired
    FogService fog;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;
    UUID picture;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Objects", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo p = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);
        picture = images.store(gm, sessionId, TestImages.png("Table.png"), ImageType.OBJECT);
    }

    private BoardEvent add(double x, double y) {
        return objectCommands.addObject(gm, sessionId, mapId, new AddObjectCommand("Table", picture, x, y, 0.5, 1.33, false, null, null));
    }

    private void update(UUID id, boolean playersCanMove, boolean revealed) {
        update(id, playersCanMove, revealed, null);
    }

    /** Sets the object's permissions; a null {@code locked} keeps whether it is locked. */
    private void update(UUID id, boolean playersCanMove, boolean revealed, Boolean locked) {
        objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(id, "Table", picture, 0.5, 1.33, playersCanMove, revealed, false, false, null, null, null, null, null, locked));
    }

    /** The objects the participant gets, once the automatic fog recalculations are done (see {@link AwaitFog}). */
    private List<MapObjectDto> objectsOf(ParticipantPrincipal who) {
        AwaitFog.done(fog);
        return snapshots.snapshot(who, sessionId).maps().stream()
                .filter(m -> m.id().equals(mapId)).findFirst().orElseThrow()
                .objects();
    }

    @Test
    void aNewObjectIsHiddenFromPlayersUntilRevealed() {
        BoardEvent added = add(100, 100);
        UUID id = added.object().id();

        assertThat(added.object().width()).isEqualTo(0.5);
        assertThat(added.object().height()).isEqualTo(1.33);
        assertThat(added.object().revealed()).isFalse();
        assertThat(added.object().playersCanMove()).isFalse();
        assertThat(filter.forPlayers(added)).isNull();
        assertThat(objectsOf(gm)).extracting(MapObjectDto::id).containsExactly(id);
        assertThat(objectsOf(player)).isEmpty();

        update(id, false, true);
        assertThat(objectsOf(player)).extracting(MapObjectDto::id).containsExactly(id);

        BoardEvent hidden = objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(id, "Table", picture, 0.5, 1.33, false, false, false, false, null, null, null, null, null, null)).getFirst();
        assertThat(filter.forPlayers(hidden)).isEqualTo(BoardEvent.objectRemoved(mapId, id));
        assertThat(objectsOf(player)).isEmpty();
    }

    @Test
    void playersSeeTheNameAndDescriptionOnceRevealed() {
        UUID id = add(100, 100).object().id();
        BoardEvent hidden = objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(id, "Chest", picture, 1, 1, false, false, false, false, null, "*Locked*", null, null, null, null)).getFirst();
        assertThat(objectsOf(player)).isEmpty();
        assertThat(filter.forPlayers(hidden)).isNotEqualTo(hidden);

        BoardEvent revealed = objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(id, "Chest", picture, 1, 1, false, true, false, false, null, null, null, null, null, null)).getFirst();

        // A null description keeps the current one.
        assertThat(revealed.object().description()).isEqualTo("*Locked*");
        assertThat(objectsOf(player)).singleElement().satisfies(o -> {
            assertThat(o.name()).isEqualTo("Chest");
            assertThat(o.description()).isEqualTo("*Locked*");
        });
        assertThat(filter.forPlayers(revealed)).isEqualTo(revealed);
    }

    @Test
    void anObjectIsAddedWithATrimmedDescription() {
        MapObjectDto added = objectCommands.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Altar", picture, 0, 0, 1, 1, false, null, "  Cold to the touch  ")).object();
        assertThat(added.description()).isEqualTo("Cold to the touch");
        assertThat(objectCommands.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Rock", picture, 0, 0, 1, 1, false, null, null)).object().description())
                .isEmpty();
    }

    @Test
    void moveAndRotationPersistOnlyWhenDone() {
        UUID id = add(100, 100).object().id();

        BoardEvent dragging = objectCommands.moveObject(gm, sessionId, mapId, new MoveObjectCommand(id, 10, 20, 30, false)).getFirst();
        assertThat(dragging.settled()).isFalse();
        assertThat(dragging.object().x()).isEqualTo(10);
        assertThat(objectsOf(gm).getFirst().x()).isEqualTo(100);

        objectCommands.moveObject(gm, sessionId, mapId, new MoveObjectCommand(id, 123, 456, -90, true));
        MapObjectDto moved = objectsOf(gm).getFirst();
        assertThat(moved.x()).isEqualTo(123);
        assertThat(moved.y()).isEqualTo(456);
        assertThat(moved.rotation()).isEqualTo(270);
    }

    @Test
    void playersMoveAndRotateOnlyWhenAllowedAndTheyCanSeeIt() {
        UUID id = add(100, 100).object().id();
        MoveObjectCommand turn = new MoveObjectCommand(id, 140, 100, 90, true);

        // Hidden: players may not touch it even when moving is allowed.
        update(id, true, false);
        assertThatThrownBy(() -> objectCommands.moveObject(player, sessionId, mapId, turn))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        // Revealed but not movable.
        update(id, false, true);
        assertThatThrownBy(() -> objectCommands.moveObject(player, sessionId, mapId, turn))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        update(id, true, true);
        objectCommands.moveObject(player, sessionId, mapId, turn);
        assertThat(objectsOf(gm).getFirst().rotation()).isEqualTo(90);
        assertThat(objectsOf(gm).getFirst().x()).isEqualTo(140);
    }

    @Test
    void nobodyMovesALockedObjectUntilTheGmUnlocksIt() {
        UUID id = add(100, 100).object().id();
        MoveObjectCommand turn = new MoveObjectCommand(id, 140, 100, 90, true);
        MoveObjectCommand drag = new MoveObjectCommand(id, 120, 100, 0, false);

        update(id, true, true, true);
        assertThat(objectsOf(gm).getFirst().locked()).isTrue();
        assertThatThrownBy(() -> objectCommands.moveObject(gm, sessionId, mapId, turn))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403").hasMessageContaining("locked");
        assertThatThrownBy(() -> objectCommands.moveObject(gm, sessionId, mapId, drag))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> objectCommands.moveObject(player, sessionId, mapId, turn))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        // Changing the other settings keeps it locked.
        update(id, true, true);
        assertThat(objectsOf(gm).getFirst().locked()).isTrue();
        assertThatThrownBy(() -> objectCommands.moveObject(gm, sessionId, mapId, turn))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        // Unlocked, it can be moved again by whoever could before.
        update(id, true, true, false);
        objectCommands.moveObject(player, sessionId, mapId, turn);
        objectCommands.moveObject(gm, sessionId, mapId, new MoveObjectCommand(id, 160, 100, 0, true));
        MapObjectDto moved = objectsOf(gm).getFirst();
        assertThat(moved.locked()).isFalse();
        assertThat(moved.x()).isEqualTo(160);
    }

    @Test
    void onlyTheGmAddsEditsAndRemovesObjects() {
        UUID id = add(100, 100).object().id();
        assertThatThrownBy(() -> objectCommands.addObject(player, sessionId, mapId,
                new AddObjectCommand("Mine", picture, 0, 0, 1, 1, false, null, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> objectCommands.updateObject(player, sessionId, mapId,
                new UpdateObjectCommand(id, "Hacked", picture, 1, 1, true, true, true, false, null, null, null, null, null, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> objectCommands.removeObject(player, sessionId, mapId, new RemoveObjectCommand(id)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        objectCommands.removeObject(gm, sessionId, mapId, new RemoveObjectCommand(id));
        assertThat(objectsOf(gm)).isEmpty();
    }

    @Test
    void newObjectsGoOnTopAndTheGmRestacksThem() {
        UUID first = add(100, 100).object().id();
        UUID second = add(100, 100).object().id();
        UUID third = add(100, 100).object().id();
        assertThat(objectsOf(gm)).extracting(MapObjectDto::id).containsExactly(first, second, third);

        // The list is top first: the first object goes on top, the others keep their order beneath it.
        List<BoardEvent> events = objectCommands.reorderObjects(gm, sessionId, mapId,
                new ReorderObjectsCommand(List.of(first, third, second)));
        assertThat(objectsOf(gm)).extracting(MapObjectDto::id).containsExactly(second, third, first);
        assertThat(events).extracting(BoardEvent::type).containsOnly(EventType.OBJECT_UPDATED);
        assertThat(events).extracting(e -> e.object().id()).containsExactlyInAnyOrder(first, second, third);

        assertThatThrownBy(() -> objectCommands.reorderObjects(player, sessionId, mapId,
                new ReorderObjectsCommand(List.of(second, third, first))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> objectCommands.reorderObjects(gm, sessionId, mapId,
                new ReorderObjectsCommand(List.of(first, second))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("out of date");
    }

    @Test
    void theGmDuplicatesAnObjectWithEverythingButItsIdOneSquareFurtherOnOnTopHiddenAndUnlocked() {
        UUID id = add(100, 100).object().id();
        UUID crown = images.store(gm, sessionId, TestImages.png("Crown.png"), ImageType.OBJECT);
        objectCommands.moveObject(gm, sessionId, mapId, new MoveObjectCommand(id, 140, 210, 45, true));
        objectCommands.updateObject(gm, sessionId, mapId, new UpdateObjectCommand(id, "Smoke", picture, 2, 3, true, true,
                false, false, "#336699", "Thick *smoke*", 2, 0.6, crown, true));
        UUID above = add(300, 300).object().id();
        MapObjectDto original = objectsOf(gm).getFirst();

        BoardEvent duplicated = objectCommands.duplicateObject(gm, sessionId, mapId, new DuplicateObjectCommand(id, null)).getFirst();

        assertThat(duplicated.type()).isEqualTo(EventType.OBJECT_ADDED);
        MapObjectDto copy = duplicated.object();
        assertThat(copy.id()).isNotEqualTo(id);
        assertThat(copy).usingRecursiveComparison()
                .ignoringFields("id", "x", "y", "stackOrder", "revealed", "locked")
                .isEqualTo(original);
        // The same pictures, not copies of them.
        assertThat(copy.imageId()).isEqualTo(picture);
        assertThat(copy.overheadImageId()).isEqualTo(crown);
        assertThat(images.list(sessionId)).hasSize(2);
        assertThat(copy.x()).isEqualTo(210);
        assertThat(copy.y()).isEqualTo(280);
        assertThat(objectsOf(gm)).extracting(MapObjectDto::id).containsExactly(id, above, copy.id());
        // Hidden from the players, like any new object, although the original is revealed.
        assertThat(original.revealed()).isTrue();
        assertThat(copy.revealed()).isFalse();
        assertThat(filter.forPlayers(duplicated)).isNull();
        assertThat(objectsOf(player)).extracting(MapObjectDto::id).containsExactly(id);
        // Unlocked, so it can be put in place, although the original is locked.
        assertThat(original.locked()).isTrue();
        assertThat(copy.locked()).isFalse();
    }

    @Test
    void aCopyTakesTheIdTheClientChose_unlessThatIdIsTaken() {
        UUID id = add(100, 100).object().id();
        UUID chosen = UUID.randomUUID();

        BoardEvent duplicated = objectCommands.duplicateObject(gm, sessionId, mapId,
                new DuplicateObjectCommand(id, chosen)).getFirst();

        assertThat(duplicated.object().id()).isEqualTo(chosen);
        assertThat(objectsOf(gm)).extracting(MapObjectDto::id).containsExactly(id, chosen);
        assertThatThrownBy(() -> objectCommands.duplicateObject(gm, sessionId, mapId,
                new DuplicateObjectCommand(id, chosen)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> objectCommands.duplicateObject(gm, sessionId, mapId,
                new DuplicateObjectCommand(chosen, id)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThat(objectsOf(gm)).hasSize(2);
    }

    @Test
    void onlyTheGmDuplicatesObjectsOfTheMap() {
        UUID id = add(100, 100).object().id();
        assertThatThrownBy(() -> objectCommands.duplicateObject(player, sessionId, mapId, new DuplicateObjectCommand(id, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> objectCommands.duplicateObject(gm, sessionId, mapId, new DuplicateObjectCommand(UUID.randomUUID(), null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThatThrownBy(() -> objectCommands.duplicateObject(gm, sessionId, mapId, new DuplicateObjectCommand(null, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThat(objectsOf(gm)).hasSize(1);
    }

    @Test
    void anObjectNeedsNoImageAndItsImageCanBeRemoved() {
        MapObjectDto pillar = objectCommands.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Pillar", null, 245, 245, 1, 1, true, null, null)).object();
        assertThat(pillar.imageId()).isNull();

        UUID table = add(100, 100).object().id();
        objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(table, "Table", null, 0.5, 1.33, false, false, false, false, null, null, null, null, null, null));
        assertThat(objectsOf(gm)).filteredOn(o -> o.id().equals(table)).singleElement()
                .extracting(MapObjectDto::imageId).isNull();
    }

    @Test
    void anObjectCanHaveAPictureOverTheTokens_withOrWithoutOneBeneathThem() {
        UUID id = add(100, 100).object().id();
        assertThat(objectsOf(gm).getFirst().overheadImageId()).isNull();
        UUID roof = images.store(gm, sessionId, TestImages.png("Roof.png"), ImageType.OBJECT);

        BoardEvent roofed = objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(id, "House", picture, 4, 3, false, true, false, false, null, null, null, null, roof, null)).getFirst();

        assertThat(roofed.object().imageId()).isEqualTo(picture);
        assertThat(roofed.object().overheadImageId()).isEqualTo(roof);
        assertThat(filter.forPlayers(roofed)).isEqualTo(roofed);
        assertThat(objectsOf(player)).singleElement().extracting(MapObjectDto::overheadImageId).isEqualTo(roof);

        // A tree: only its crown, over the tokens.
        objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(id, "Oak", null, 3, 3, false, true, false, true, null, null, null, null, roof, null));
        assertThat(objectsOf(gm)).singleElement().satisfies(o -> {
            assertThat(o.imageId()).isNull();
            assertThat(o.overheadImageId()).isEqualTo(roof);
        });

        objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(id, "Oak", picture, 3, 3, false, true, false, true, null, null, null, null, null, null));
        assertThat(objectsOf(gm).getFirst().overheadImageId()).isNull();

        assertThatThrownBy(() -> objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(id, "Oak", picture, 3, 3, false, true, false, true, null, null, null, null,
                        UUID.randomUUID(), null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Unknown image");
    }

    @Test
    void anObjectHasAColorThatIsGreyByDefault() {
        assertThat(add(100, 100).object().color()).isEqualTo("#808080");

        MapObjectDto pillar = objectCommands.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Pillar", null, 245, 245, 1, 1, true, "#AA3300", null)).object();
        assertThat(pillar.color()).isEqualTo("#aa3300");

        MapObjectDto recolored = objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(pillar.id(), "Pillar", null, 1, 1, false, true, false, true, "#0055ff", null, null, null, null, null)).getFirst().object();
        assertThat(recolored.color()).isEqualTo("#0055ff");
        assertThat(objectsOf(player).getFirst().color()).isEqualTo("#0055ff");

        // A see-through color keeps its alpha byte.
        MapObjectDto glass = objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(pillar.id(), "Pillar", null, 1, 1, false, true, false, true, "#0055FF80", null, null, null, null, null)).getFirst().object();
        assertThat(glass.color()).isEqualTo("#0055ff80");
        assertThat(objectCommands.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Mist", null, 0, 0, 1, 1, true, "#ffffff40", null)).object().color())
                .isEqualTo("#ffffff40");
        objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(pillar.id(), "Pillar", null, 1, 1, false, true, false, true, "#0055ff", null, null, null, null, null));

        // Without a color the update keeps the current one.
        MapObjectDto kept = objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(pillar.id(), "Pillar", null, 1, 1, false, true, false, true, null, null, null, null, null, null)).getFirst().object();
        assertThat(kept.color()).isEqualTo("#0055ff");

        assertThatThrownBy(() -> objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(pillar.id(), "Pillar", null, 1, 1, false, true, false, true, "red", null, null, null, null, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Color");
    }

    @Test
    void invalidObjectsAreRejected() {
        assertThatThrownBy(() -> objectCommands.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Table", UUID.randomUUID(), 0, 0, 1, 1, false, null, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Unknown image");
        assertThatThrownBy(() -> objectCommands.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Table", picture, 0, 0, 0.05, 1, false, null, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("size");
        assertThatThrownBy(() -> objectCommands.addObject(gm, sessionId, mapId,
                new AddObjectCommand(" ", picture, 0, 0, 1, 1, false, null, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("name");
    }

    @Test
    void withFogPlayersSeeRevealedObjectsOnlyInExploredAreas() {
        UUID pc = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.PC, "Alice", null, 210, 210, "#ff0000", player.participantId(), null))
                .token().id();
        tokenCommands.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 3));
        UUID near = add(280, 210).object().id();
        UUID far = add(1800, 1200).object().id();
        update(near, false, true);
        update(far, false, true);

        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
        assertThat(objectsOf(player)).extracting(MapObjectDto::id).containsExactly(near);
        assertThat(lastPlayerFogUpdate().hiddenObjectIds()).containsExactly(far);

        // Dropped in unexplored territory, it disappears for the players.
        BoardEvent dropped = objectCommands.moveObject(gm, sessionId, mapId, new MoveObjectCommand(near, 1700, 1200, 0, true)).getFirst();
        assertThat(filter.forPlayers(dropped).type()).isEqualTo(EventType.OBJECT_REMOVED);

        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(false, false));
        assertThat(lastPlayerFogUpdate().revealedObjects()).extracting(MapObjectDto::id)
                .containsExactlyInAnyOrder(near, far);
    }

    @Test
    void aBlockingObjectHidesWhatIsBehindItButNotItself() {
        UUID pc = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.PC, "Alice", null, 105, 245, "#ff0000", player.participantId(), null))
                .token().id();
        tokenCommands.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 6));
        // A bookcase one square wide and three high, standing between the PC and a chest.
        UUID bookcase = objectCommands.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Bookcase", picture, 245, 245, 1, 3, false, null, null)).object().id();
        UUID chest = add(385, 245).object().id();
        update(chest, false, true);
        objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(bookcase, "Bookcase", picture, 1, 3, false, true, false, false, null, null, null, null, null, null));
        assertThat(objectsOf(gm).getFirst().blocksVision()).isFalse();

        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
        assertThat(objectsOf(player)).extracting(MapObjectDto::id).containsExactlyInAnyOrder(bookcase, chest);

        // Exploration is kept, so start over to see what the PC sees now.
        objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(bookcase, "Bookcase", picture, 1, 3, false, true, true, false, null, null, null, null, null, null));
        wallCommands.resetExploration(gm, sessionId, mapId);
        assertThat(objectsOf(player)).extracting(MapObjectDto::id).containsExactly(bookcase);

        // Standing on it, the PC looks out over it.
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 245, 245, true));
        wallCommands.resetExploration(gm, sessionId, mapId);
        assertThat(objectsOf(player)).extracting(MapObjectDto::id).containsExactlyInAnyOrder(bookcase, chest);
    }

    @Test
    void anObjectIsSolidUntilTheGmFadesIt() {
        UUID id = add(100, 100).object().id();
        assertThat(objectsOf(gm).getFirst().opacity()).isEqualTo(1);

        BoardEvent faded = objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(id, "Smoke", null, 1, 1, false, true, false, false, null, null, null, 0.604, null, null)).getFirst();
        assertThat(faded.object().opacity()).isEqualTo(0.6);
        assertThat(objectsOf(player)).singleElement().extracting(MapObjectDto::opacity).isEqualTo(0.6);

        // Without an opacity the update keeps the current one.
        objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(id, "Smoke", null, 1, 1, false, true, false, false, null, null, null, null, null, null));
        assertThat(objectsOf(gm).getFirst().opacity()).isEqualTo(0.6);

        for (double invalid : new double[]{0.05, 1.5, Double.NaN}) {
            assertThatThrownBy(() -> objectCommands.updateObject(gm, sessionId, mapId,
                    new UpdateObjectCommand(id, "Smoke", null, 1, 1, false, true, false, false, null, null, null, invalid, null, null)))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Opacity");
        }
    }

    @Test
    void aRoundObjectIsAsHighAsItIsWide() {
        MapObjectDto added = objectCommands.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Well", picture, 245, 245, 1.5, 3, true, null, null)).object();
        assertThat(added.round()).isTrue();
        assertThat(added.height()).isEqualTo(1.5);

        MapObjectDto updated = objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(added.id(), "Well", picture, 2, 0.5, false, false, false, true, null, null, null, null, null, null)).getFirst().object();
        assertThat(updated.width()).isEqualTo(2);
        assertThat(updated.height()).isEqualTo(2);

        MapObjectDto square = objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(added.id(), "Well", picture, 2, 1, false, false, false, false, null, null, null, null, null, null)).getFirst().object();
        assertThat(square.round()).isFalse();
        assertThat(square.height()).isEqualTo(1);
    }

    @Test
    void aRoundBlockingObjectHidesWhatIsBehindIt() {
        UUID pc = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.PC, "Alice", null, 105, 245, "#ff0000", player.participantId(), null))
                .token().id();
        tokenCommands.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 6));
        UUID pillar = objectCommands.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Pillar", picture, 245, 245, 2, 2, true, null, null)).object().id();
        objectCommands.updateObject(gm, sessionId, mapId,
                new UpdateObjectCommand(pillar, "Pillar", picture, 2, 2, false, true, true, true, null, null, null, null, null, null));
        UUID chest = add(385, 245).object().id();
        update(chest, false, true);

        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
        wallCommands.resetExploration(gm, sessionId, mapId);

        assertThat(objectsOf(player)).extracting(MapObjectDto::id).containsExactly(pillar);
    }

    /**
     * Darkness three squares across, centred at (385, 245), so it covers x 280-490 and y 140-350. A PC at (105, 245)
     * sees eight squares; revealed NPCs show what the players see right now.
     */
    @Nested
    class Darkness {

        UUID pc;
        UUID darkness;

        @BeforeEach
        void setUp() {
            pc = tokenCommands.addToken(gm, sessionId, mapId,
                    new AddTokenCommand(TokenType.PC, "Alice", null, 105, 245, "#ff0000", player.participantId(), null))
                    .token().id();
            tokenCommands.setVision(gm, sessionId, mapId, new SetVisionCommand(pc, 8));
            darkness = objectCommands.addObject(gm, sessionId, mapId,
                    new AddObjectCommand("Darkness", null, 385, 245, 3, 3, false, "#000000", null)).object().id();
        }

        private MapObjectDto makeDarkness(boolean blocksVision, Integer visionLimit) {
            return objectCommands.updateObject(gm, sessionId, mapId, new UpdateObjectCommand(darkness, "Darkness", null, 3, 3,
                    false, true, blocksVision, false, null, null, visionLimit, null, null, null)).getFirst().object();
        }

        private UUID npc(String name, double x, double y) {
            UUID id = tokenCommands.addToken(gm, sessionId, mapId,
                    new AddTokenCommand(TokenType.NPC, name, null, x, y, "#00ff00", null, null)).token().id();
            tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(id, true));
            return id;
        }

        private List<UUID> npcsSeen() {
            AwaitFog.done(fog);
            return snapshots.snapshot(player, sessionId).maps().stream()
                    .filter(m -> m.id().equals(mapId)).findFirst().orElseThrow()
                    .tokens().stream().filter(t -> t.type() == TokenType.NPC).map(TokenDto::id).toList();
        }

        @Test
        void pcsOutsideSeeOnlyTheLimitIntoItAndNothingBehindIt() {
            UUID near = npc("Near", 175, 245);
            UUID edge = npc("Edge", 315, 245);
            UUID inside = npc("Inside", 385, 245);
            UUID behind = npc("Behind", 595, 245);
            maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
            assertThat(npcsSeen()).containsExactlyInAnyOrder(near, edge, inside, behind);

            assertThat(makeDarkness(false, 1).visionLimit()).isEqualTo(1);
            wallCommands.resetExploration(gm, sessionId, mapId);
            assertThat(npcsSeen()).containsExactlyInAnyOrder(near, edge);
            // The players know the darkness is there once they have looked at its edge.
            assertThat(objectsOf(player)).extracting(MapObjectDto::id).containsExactly(darkness);

            // Unlike a blocking object, darkness that also blocks the view still hides what is inside it.
            makeDarkness(true, 1);
            assertThat(npcsSeen()).containsExactlyInAnyOrder(near, edge);

            // At 0 the view stops at its edge.
            makeDarkness(false, 0);
            assertThat(npcsSeen()).containsExactly(near);
        }

        @Test
        void aPcInsideSeesOnlyAsFarAsItsLimitThroughTheDarkness() {
            UUID close = npc("Close", 420, 245);
            UUID away = npc("Away", 525, 245);
            UUID outside = npc("Outside", 175, 245);
            makeDarkness(false, 1);
            tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 385, 245, true));
            maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
            assertThat(npcsSeen()).containsExactly(close);

            // Half a square from the edge, the PC sees out of the darkness on that side, but no deeper into it.
            tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 315, 245, true));
            assertThat(npcsSeen()).containsExactly(outside);

            tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(pc, 385, 245, true));
            makeDarkness(false, 0);
            assertThat(npcsSeen()).isEmpty();

            // Without darkness the PC sees as far as its own vision again.
            makeDarkness(false, null);
            assertThat(npcsSeen()).containsExactlyInAnyOrder(close, away, outside);
        }

        @Test
        void movingDarknessChangesWhatThePcsSee() {
            UUID inside = npc("Inside", 385, 245);
            objectCommands.moveObject(gm, sessionId, mapId, new MoveObjectCommand(darkness, 1500, 1000, 0, true));
            makeDarkness(false, 0);
            maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
            assertThat(npcsSeen()).containsExactly(inside);

            objectCommands.moveObject(gm, sessionId, mapId, new MoveObjectCommand(darkness, 385, 245, 0, true));
            assertThat(npcsSeen()).isEmpty();

            objectCommands.removeObject(gm, sessionId, mapId, new RemoveObjectCommand(darkness));
            assertThat(npcsSeen()).containsExactly(inside);
        }

        @Test
        void theLimitIsBetweenZeroAndThirtySquares() {
            assertThatThrownBy(() -> makeDarkness(false, -1))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("darkness");
            assertThatThrownBy(() -> makeDarkness(false, 31))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("darkness");
            assertThat(makeDarkness(false, 30).visionLimit()).isEqualTo(30);
            assertThat(makeDarkness(false, null).visionLimit()).isNull();
        }
    }

    private FogUpdate lastPlayerFogUpdate() {
        return events.stream(FogChanged.class)
                .filter(c -> c.players() != null)
                .reduce((first, second) -> second)
                .orElseThrow()
                .players()
                .fogUpdate();
    }
}
