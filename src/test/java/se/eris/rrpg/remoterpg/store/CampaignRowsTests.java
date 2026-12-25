package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;

/** A campaign's state is never changed: a commit makes a new one, sharing the groups it did not change. */
class CampaignRowsTests {

    private final GameSession session = new GameSession("Campaign", "JOIN");
    private final UUID mapA = UUID.randomUUID();
    private final UUID mapB = UUID.randomUUID();
    private final Wall wall = new Wall(session.getId(), mapA, 0, 0, 1, 1, WallKind.WALL);
    private final Wall other = new Wall(session.getId(), mapB, 0, 0, 1, 1, WallKind.DOOR);
    private final CampaignRows rows = UnitOfWorkTests.rows(session.getId(),
            Map.of(Kinds.GAME_SESSION, List.of(session), Kinds.WALL, List.of(wall, other)));

    @Test
    void thingsAreFoundByIdAndByGroup() {
        assertThat(rows.get(Kinds.WALL, wall.getId())).isEqualTo(Kinds.WALL.toStored().apply(wall));
        assertThat(rows.group(Kinds.WALL, mapA)).hasSize(1);
        assertThat(rows.all(Kinds.WALL)).hasSize(2);
        assertThat(rows.count(Kinds.WALL)).isEqualTo(2);
        assertThat(rows.get(Kinds.TOKEN, wall.getId())).isNull();
        assertThat(rows.group(Kinds.TOKEN, mapA)).isEmpty();
    }

    @Test
    void aChangeMakesANewStateWithAHigherVersion_andLeavesTheOldOneAsItWas() {
        Wall moved = Kinds.WALL.toEntity().apply(rows.get(Kinds.WALL, wall.getId()));
        moved.setMapId(mapB);
        CampaignRows after = rows.with(Map.of(Kinds.WALL, Map.of(wall.getId(), Kinds.WALL.toStored().apply(moved))));

        assertThat(after.version()).isEqualTo(rows.version() + 1);
        assertThat(after.group(Kinds.WALL, mapA)).isEmpty();
        assertThat(after.group(Kinds.WALL, mapB)).hasSize(2);
        assertThat(rows.group(Kinds.WALL, mapA)).hasSize(1);

        Map<UUID, Stored> gone = new HashMap<>();
        gone.put(other.getId(), null);
        CampaignRows fewer = after.with(Map.of(Kinds.WALL, gone));
        assertThat(fewer.ids(Kinds.WALL)).containsExactly(wall.getId());
        assertThat(fewer.get(Kinds.WALL, other.getId())).isNull();
        assertThat(rows.with(Map.of(Kinds.WALL, Map.of()))).isSameAs(rows);
    }

    @Test
    void aCharacterIsTheCampaignsWhenOneOfItsTokensIs() {
        Token token = new Token(session.getId(), mapA, TokenType.NPC, "Orc", 0, 0, "#00ff00", null, null);
        CampaignRows withToken = rows.with(Map.of(Kinds.TOKEN,
                Map.of(token.getId(), Kinds.TOKEN.toStored().apply(token))));

        assertThat(withToken.hasCharacter(token.getCharacterId())).isTrue();
        assertThat(withToken.hasCharacter(wall.getId())).isFalse();
        assertThat(rows.hasCharacter(token.getCharacterId())).isFalse();
    }

    @Test
    void whatIsWorkedOutFromAStateIsMadeOnce() {
        AtomicInteger made = new AtomicInteger();
        assertThat(rows.<Integer>view("walls", made::incrementAndGet)).isEqualTo(1);
        assertThat(rows.<Integer>view("walls", made::incrementAndGet)).isEqualTo(1);
        assertThat(rows.<Integer>view("other", made::incrementAndGet)).isEqualTo(2);
    }

    /** How many walls a group view was given, and how many times one was made. */
    private final AtomicInteger counted = new AtomicInteger();

    private int walls(CampaignRows state, UUID map) {
        return state.groupView(Kinds.WALL, map, "count", things -> {
            counted.incrementAndGet();
            return things.size();
        });
    }

    private static Map<Kind<?>, Map<UUID, Stored>> change(Wall changed) {
        return Map.of(Kinds.WALL, Map.of(changed.getId(), Kinds.WALL.toStored().apply(changed)));
    }

    @Test
    void whatIsWorkedOutFromAGroupIsMadeOnce_fromItsThingsAlone() {
        assertThat(walls(rows, mapA)).isEqualTo(1);
        assertThat(walls(rows, mapA)).isEqualTo(1);
        assertThat(counted).hasValue(1);

        // Another group, another key and another kind are each their own
        assertThat(walls(rows, mapB)).isEqualTo(1);
        assertThat(rows.<Integer>groupView(Kinds.WALL, mapA, "other", Collection::size)).isEqualTo(1);
        assertThat(rows.<Integer>groupView(Kinds.TOKEN, mapA, "count", Collection::size)).isZero();
        assertThat(counted).hasValue(2);
    }

    @Test
    void whatIsWorkedOutFromAGroupStandsWhileTheGroupDoes_whateverElseChanges() {
        walls(rows, mapA);
        Token token = new Token(session.getId(), mapA, TokenType.NPC, "Orc", 0, 0, "#00ff00", null, null);
        CampaignRows withToken = rows.with(Map.of(Kinds.TOKEN,
                Map.of(token.getId(), Kinds.TOKEN.toStored().apply(token))));
        // A wall of another map: the same kind, another group
        CampaignRows withWallElsewhere = withToken.with(change(new Wall(session.getId(), mapB, 2, 2, 3, 3,
                WallKind.WALL)));

        assertThat(walls(withToken, mapA)).isEqualTo(1);
        assertThat(walls(withWallElsewhere, mapA)).isEqualTo(1);
        assertThat(counted).hasValue(1);
        assertThat(walls(withWallElsewhere, mapB)).isEqualTo(2);
    }

    @Test
    void whatIsWorkedOutFromAGroupIsMadeAgainOnceAThingOfItChangesComesOrGoes() {
        assertThat(walls(rows, mapA)).isEqualTo(1);

        CampaignRows added = rows.with(change(new Wall(session.getId(), mapA, 2, 2, 3, 3, WallKind.WALL)));
        assertThat(walls(added, mapA)).isEqualTo(2);

        Wall opened = Kinds.WALL.toEntity().apply(added.get(Kinds.WALL, wall.getId()));
        opened.setKind(WallKind.DOOR);
        CampaignRows changed = added.with(change(opened));
        assertThat(changed.<WallKind>groupView(Kinds.WALL, mapA, "kind of the first", things -> things.stream()
                .map(Kinds.WALL.toEntity()).filter(w -> w.getId().equals(wall.getId())).findFirst().orElseThrow()
                .getKind())).isEqualTo(WallKind.DOOR);
        assertThat(walls(changed, mapA)).isEqualTo(2);
        assertThat(counted).hasValue(3);

        Map<UUID, Stored> gone = new HashMap<>();
        gone.put(wall.getId(), null);
        assertThat(walls(changed.with(Map.of(Kinds.WALL, gone)), mapA)).isEqualTo(1);
        // The states before are as they were
        assertThat(walls(rows, mapA)).isEqualTo(1);
        assertThat(walls(added, mapA)).isEqualTo(2);
        assertThat(counted).hasValue(4);
    }

    @Test
    void aThingMovedToAnotherGroupChangesBoth_andAGroupThatEmptiesOrFillsIsMadeAgain() {
        assertThat(walls(rows, mapA)).isEqualTo(1);
        assertThat(walls(rows, mapB)).isEqualTo(1);
        GameMap cellar = new GameMap(session.getId(), "Cellar", 0, true);
        UUID mapC = cellar.getId();
        CampaignRows withCellar = rows.with(Map.of(Kinds.GAME_MAP,
                Map.of(mapC, Kinds.GAME_MAP.toStored().apply(cellar))));
        assertThat(walls(withCellar, mapC)).isZero();

        Wall moved = Kinds.WALL.toEntity().apply(rows.get(Kinds.WALL, wall.getId()));
        moved.setMapId(mapB);
        CampaignRows after = withCellar.with(change(moved));

        assertThat(walls(after, mapA)).isZero();
        assertThat(walls(after, mapB)).isEqualTo(2);
        // A map's group with nothing in it, before and after, stands
        assertThat(counted).hasValue(5);
        assertThat(walls(after, mapC)).isZero();
        assertThat(counted).hasValue(5);

        moved.setMapId(mapC);
        assertThat(walls(after.with(change(moved)), mapC)).isEqualTo(1);
    }

    @Test
    void whatIsWorkedOutFromAGroupWithNothingInItStandsWhileItsMapDoes_andGoesWithIt() {
        GameMap map = new GameMap(session.getId(), "Cellar", 0, true);
        CampaignRows withMap = rows.with(Map.of(Kinds.GAME_MAP,
                Map.of(map.getId(), Kinds.GAME_MAP.toStored().apply(map))));
        assertThat(walls(withMap, map.getId())).isZero();

        // Another thing taken away leaves it standing
        Map<UUID, Stored> wallGone = new HashMap<>();
        wallGone.put(other.getId(), null);
        CampaignRows fewer = withMap.with(Map.of(Kinds.WALL, wallGone));
        assertThat(walls(fewer, map.getId())).isZero();
        assertThat(counted).hasValue(1);

        // The map deleted: nothing worked out for it is kept, in that state or those after it
        Map<UUID, Stored> mapGone = new HashMap<>();
        mapGone.put(map.getId(), null);
        CampaignRows without = fewer.with(Map.of(Kinds.GAME_MAP, mapGone));
        CampaignRows later = without.with(change(new Wall(session.getId(), mapA, 2, 2, 3, 3, WallKind.WALL)));
        assertThat(walls(later, map.getId())).isZero();
        assertThat(counted).hasValue(2);
    }

    @Test
    void whatIsWorkedOutFromAGroupWithNothingInItGoesWithItsMap_alsoWhenAnotherThingHasTheMapsId() {
        GameMap map = new GameMap(session.getId(), "Cellar", 0, true);
        CampaignRows withMap = rows.with(Map.of(Kinds.GAME_MAP,
                Map.of(map.getId(), Kinds.GAME_MAP.toStored().apply(map))));
        assertThat(walls(withMap, map.getId())).isZero();

        // A drawing on another map with the cellar's id as its own: a client chooses a new drawing's id
        Stroke drawing = new Stroke(session.getId(), mapA, "#000000", 2, "0,0,10,10", true);
        drawing.setId(map.getId());
        CampaignRows withDrawing = withMap.with(Map.of(Kinds.STROKE,
                Map.of(drawing.getId(), Kinds.STROKE.toStored().apply(drawing))));
        assertThat(walls(withDrawing, map.getId())).isZero();
        assertThat(counted).hasValue(1);

        Map<UUID, Stored> mapGone = new HashMap<>();
        mapGone.put(map.getId(), null);
        CampaignRows without = withDrawing.with(Map.of(Kinds.GAME_MAP, mapGone));
        assertThat(without.get(Kinds.STROKE, map.getId())).isNotNull();
        assertThat(walls(without, map.getId())).isZero();
        assertThat(counted).hasValue(2);
    }

    @Test
    void whatIsWorkedOutForAGroupThatIsNoMapIsKeptWithItsStateAlone() {
        UUID none = UUID.randomUUID();
        assertThat(walls(rows, none)).isZero();
        assertThat(walls(rows, none)).isZero();
        assertThat(counted).hasValue(1);

        // Any change, one that takes nothing away too
        CampaignRows added = rows.with(change(new Wall(session.getId(), mapA, 2, 2, 3, 3, WallKind.WALL)));
        assertThat(walls(added, none)).isZero();
        assertThat(counted).hasValue(2);
    }

    /** What stands from state to state is always what the state would make afresh. */
    @ParameterizedTest
    @ValueSource(longs = {1, 2, 3, 4, 5})
    void afterAnyChangesAGroupViewIsWhatItsStateMakesAfresh(long seed) {
        Random random = new Random(seed);
        List<GameMap> caves = List.of(new GameMap(session.getId(), "A", 0, true),
                new GameMap(session.getId(), "B", 1, true), new GameMap(session.getId(), "C", 2, true));
        List<UUID> maps = caves.stream().map(GameMap::getId).toList();
        List<Wall> made = new ArrayList<>();
        CampaignRows state = rows;
        for (int step = 0; step < 300; step++) {
            if (random.nextInt(4) == 0) { // a map added, or deleted and its walls after it
                GameMap cave = caves.get(random.nextInt(3));
                Map<UUID, Stored> change = new HashMap<>();
                change.put(cave.getId(), state.hasMap(cave.getId()) ? null : Kinds.GAME_MAP.toStored().apply(cave));
                state = state.with(Map.of(Kinds.GAME_MAP, change));
            }
            Map<UUID, Stored> changes = new HashMap<>();
            for (int n = random.nextInt(3); n >= 0; n--) {
                int what = random.nextInt(4);
                if (what == 0 || made.isEmpty()) {
                    Wall added = new Wall(session.getId(), maps.get(random.nextInt(3)), step, 0, 1, 1, WallKind.WALL);
                    made.add(added);
                    changes.put(added.getId(), Kinds.WALL.toStored().apply(added));
                } else {
                    Wall picked = made.get(random.nextInt(made.size()));
                    if (what == 1) {
                        made.remove(picked);
                        changes.put(picked.getId(), null);
                    } else {
                        if (what == 2) {
                            picked.setMapId(maps.get(random.nextInt(3)));
                        } else {
                            picked.setKind(random.nextBoolean() ? WallKind.DOOR : WallKind.WINDOW);
                        }
                        changes.put(picked.getId(), Kinds.WALL.toStored().apply(picked));
                    }
                }
            }
            state = state.with(Map.of(Kinds.WALL, changes));
            for (UUID map : maps) {
                if (random.nextInt(3) > 0) {
                    CampaignRows now = state;
                    assertThat(now.<List<Stored>>groupView(Kinds.WALL, map, "sorted", CampaignRowsTests::sorted))
                            .as("step %d", step).isEqualTo(sorted(now.group(Kinds.WALL, map)));
                }
            }
        }
    }

    private static List<Stored> sorted(Collection<Stored> things) {
        return things.stream().sorted(Comparator.comparing(Kinds.WALL::id)).toList();
    }

    @Test
    void whatIsWorkedOutFromAWholeStateIsMadeAgainForEveryState() {
        AtomicInteger made = new AtomicInteger();
        rows.view("all", made::incrementAndGet);
        CampaignRows after = rows.with(change(new Wall(session.getId(), mapB, 2, 2, 3, 3, WallKind.WALL)));

        assertThat(after.<Integer>view("all", made::incrementAndGet)).isEqualTo(2);
    }
}
