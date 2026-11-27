package se.eris.rrpg.remoterpg.repository;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.MapFloor;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.store.TestPlayState;

import java.time.Instant;
import java.util.Comparator;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * What the repositories share: the things on a map are found and counted by their map, and a campaign's lists come in
 * their sort order.
 */
class PlayRepositoryTests {

    private final GameSession session = new GameSession("Campaign", "JOIN");
    private final UUID campaign = session.getId();
    private final GameMap map = new GameMap(campaign, "Map", 0, true);
    private final GameMap other = new GameMap(campaign, "Other", 1, true);
    private final Wall first = wall(map, 20);
    private final Wall second = wall(map, 10);
    private final Wall elsewhere = wall(other, 0);
    private final CampaignStat strength = new CampaignStat(campaign, "Strength", "STR", 2);
    private final CampaignStat size = new CampaignStat(campaign, "Size", "SIZ", 1);
    private final CampaignStat dexterity = new CampaignStat(campaign, "Dexterity", "DEX", 1);
    private final TestPlayState play = new TestPlayState()
            .campaign(campaign, session, map, other, first, second, elsewhere, strength, size, dexterity);
    private final WallRepository walls = new WallRepository(play.state());

    private static Wall wall(GameMap map, int secondsMade) {
        Wall wall = new Wall(map.getSessionId(), map.getId(), 0, 0, 1, 1, WallKind.WALL);
        wall.setCreatedAt(Instant.ofEpochSecond(secondsMade));
        return wall;
    }

    @Test
    void aThingIsFoundOnItsOwnMapOnly() {
        play.readOnly(() -> {
            assertThat(walls.findByIdAndMapId(first.getId(), map.getId())).map(Wall::getId).contains(first.getId());
            assertThat(walls.findByIdAndMapId(elsewhere.getId(), map.getId())).isEmpty();
            assertThat(walls.findByIdAndMapId(UUID.randomUUID(), map.getId())).isEmpty();
            assertThat(walls.findByIdAndMapId(first.getId(), UUID.randomUUID())).as("no such map").isEmpty();
        });
    }

    @Test
    void theThingsOnAMapAreCounted() {
        play.readOnly(() -> {
            assertThat(walls.countByMapId(map.getId())).isEqualTo(2);
            assertThat(walls.countByMapId(other.getId())).isEqualTo(1);
            assertThat(walls.countByMapId(UUID.randomUUID())).isZero();
        });
    }

    @Test
    void theThingsOnAMapComeInTheOrderTheyWereMadeIn() {
        play.readOnly(() -> assertThat(walls.findByMapIdOrderByCreatedAt(map.getId())).map(Wall::getId)
                .containsExactly(second.getId(), first.getId()));
    }

    @Test
    void aCampaignsListComesInItsSortOrder_thenById() {
        CampaignStatRepository stats = new CampaignStatRepository(play.state());
        UUID firstOfOne = size.getId().compareTo(dexterity.getId()) < 0 ? size.getId() : dexterity.getId();
        UUID secondOfOne = firstOfOne.equals(size.getId()) ? dexterity.getId() : size.getId();

        play.readOnly(() -> assertThat(stats.findBySessionIdOrderBySortOrder(campaign)).map(CampaignStat::getId)
                .containsExactly(firstOfOne, secondOfOne, strength.getId()));
    }

    /** Counts and the highest stack order read every one on the map or in the campaign, whatever their order. */
    @Test
    void countsAndTheHighestStackOrderReadEveryOneOfTheMapOrCampaign() {
        UUID texture = UUID.randomUUID();
        MapFloor low = new MapFloor(campaign, map.getId(), 1);
        low.setImageId(texture);
        MapFloor high = new MapFloor(campaign, map.getId(), 7);
        MapFloor away = new MapFloor(campaign, other.getId(), 9);
        away.setImageId(texture);
        MapObject pillar = new MapObject(campaign, map.getId(), "Pillar", null, 0, 0, 1, 1, 4);
        Stroke drawn = new Stroke(campaign, map.getId(), "#000000", 2, "[0,0,1,1]", true);
        Stroke gms = new Stroke(campaign, map.getId(), "#000000", 2, "[0,0,1,1]", false);
        TestPlayState board = new TestPlayState().campaign(campaign, session, map, other, high, low, away, pillar,
                drawn, gms);
        MapFloorRepository floors = new MapFloorRepository(board.state());
        MapObjectRepository objects = new MapObjectRepository(board.state());
        StrokeRepository strokes = new StrokeRepository(board.state());

        board.readOnly(() -> {
            assertThat(floors.maxStackOrder(map.getId())).isEqualTo(7);
            assertThat(floors.maxStackOrder(UUID.randomUUID())).isZero();
            assertThat(floors.countByImageId(campaign, texture)).isEqualTo(2);
            assertThat(objects.maxStackOrder(map.getId())).isEqualTo(4);
            assertThat(objects.maxStackOrder(other.getId())).isZero();
            assertThat(strokes.countByMapIdAndPlayerDrawnTrue(map.getId())).isOne();
        });
    }

    @Test
    void thingsMadeAtOnceAreOrderedById_andStackedOnesByTheirStackOrderFirst() {
        record Thing(int stackOrder, Instant createdAt, UUID id) {
        }
        Instant now = Instant.now();
        UUID low = new UUID(0, 1);
        UUID high = new UUID(0, 2);
        Comparator<Thing> made = PlayRepository.made(Thing::createdAt, Thing::id);
        Comparator<Thing> stacked = PlayRepository.stacked(Thing::stackOrder, Thing::createdAt, Thing::id);

        assertThat(made.compare(new Thing(0, now, high), new Thing(0, now, low))).isPositive();
        assertThat(made.compare(new Thing(0, now, high), new Thing(0, now.plusSeconds(1), low))).isNegative();
        assertThat(stacked.compare(new Thing(1, now, low), new Thing(0, now.plusSeconds(1), high))).isPositive();
        assertThat(stacked.compare(new Thing(0, now, high), new Thing(0, now, low))).isPositive();
    }
}
