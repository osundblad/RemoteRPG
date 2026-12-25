package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.store.TestPlayState;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * Where the lights of a dark map shine is worked out once per committed state of its campaign, so the board as each
 * participant enters or loads it again reuses it; a change worked out anew.
 */
class LightViewTests {

    private final GameSession session = new GameSession("Campaign", "JOIN");
    private final UUID campaign = session.getId();
    private final GameMap cave = new GameMap(campaign, "Cave", 0, true);
    private final GameMap field = new GameMap(campaign, "Field", 1, true);
    private final MapObject lamp = new MapObject(campaign, cave.getId(), "Lamp", null, 700, 700, 1, 1, 1);
    private final TestPlayState play = new TestPlayState();
    private final MapObjectRepository objects = new MapObjectRepository(play.state());
    private final LightService lights;

    LightViewTests() {
        cave.setDark(true);
        lamp.setLight(new Light(4, "#ffeeaa", 0.5, true, true));
        play.campaign(campaign, session, cave, field, lamp);
        BoardCaches caches = new BoardCaches(new TokenCache(play.state()), new WallCache(play.state()),
                new ObjectCache(play.state()), new StrokeCache(play.state()), new NoteCache(play.state()),
                new FloorCache(play.state()));
        lights = new LightService(new GameMapRepository(play.state(), mock(JdbcTemplate.class)),
                mock(FogService.class), caches, mock(ApplicationEventPublisher.class), play.transactions(),
                Runnable::run, play.state());
    }

    @Test
    void theLightIsWorkedOutOncePerCommittedState_andAgainOnceItChanges() {
        LightService.Shone first = lights.shone(cave);
        assertThat(first.lit()).singleElement().satisfies(s -> assertThat(s.lamp().x()).isEqualTo(700));
        assertThat(lights.shone(cave)).as("the second board").isSameAs(first);
        assertThat(lights.glows(cave, FogContext.disabled())).hasSize(1);

        play.inTransaction(() -> {
            MapObject moved = objects.findById(lamp.getId()).orElseThrow();
            moved.setX(840);
            objects.save(moved);
            // As the transaction has it, not kept with the campaign's state
            assertThat(lights.shone(cave).lit().getFirst().lamp().x()).isEqualTo(840);
            assertThat(lights.shone(cave)).isNotSameAs(first);
        });

        LightService.Shone after = lights.shone(cave);
        assertThat(after).isNotSameAs(first);
        assertThat(after.lit().getFirst().lamp().x()).isEqualTo(840);
        assertThat(lights.shone(cave)).isSameAs(after);
    }

    @Test
    void onlyALightThatWallsDoNotStopIsAskedWhetherItStandsOpen() {
        assertThat(lights.shone(cave).open()).as("walls stop it").containsExactly(false);

        play.inTransaction(() -> {
            MapObject free = objects.findById(lamp.getId()).orElseThrow();
            free.setLight(new Light(4, "#ffeeaa", 0.5, false, true));
            objects.save(free);
        });

        assertThat(lights.shone(cave).open()).as("walls do not").containsExactly(true);
    }

    @Test
    void nothingShinesOnAMapThatIsNotDark() {
        assertThat(lights.shone(field).lit()).isEmpty();
        assertThat(lights.glows(field, FogContext.disabled())).isEmpty();
    }
}
