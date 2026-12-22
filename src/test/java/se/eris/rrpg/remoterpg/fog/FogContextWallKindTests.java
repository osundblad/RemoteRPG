package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.WallDto;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A wall without a kind, which nothing stores but which the players' view must not fail on, is shown to them as a
 * plain wall: with fog off at once, with fog on once a PC has looked at it.
 */
class FogContextWallKindTests {

    private static WallDto withoutKind() {
        return new WallDto(UUID.randomUUID(), 100, 100, 240, 100, null, false, false, null);
    }

    @Test
    void withoutFogAWallWithoutAKindIsKnownAsAPlainWall() {
        WallDto wall = withoutKind();

        WallDto seen = FogContext.disabled().playerView(wall, List.of(wall));

        assertThat(seen).isNotNull();
        assertThat(seen.id()).isEqualTo(wall.id());
        assertThat(seen.kind()).isEqualTo(WallKind.WALL);
    }

    @Test
    void withFogAWallWithoutAKindIsUnknownUntilLookedAtThenAPlainWall() {
        WallDto wall = withoutKind();
        FogGrid explored = FogGrid.empty(0, 0, 1000, 1000);
        SeenWalls looked = SeenWalls.none();
        looked.mark(wall.id(), wall.length(), 0, 1);

        WallDto unseen = new FogContext(true, explored.emptied(), explored, SeenWalls.none(), "", null,
                GridShape.SQUARES).playerView(wall, List.of(wall));
        WallDto seen = new FogContext(true, explored.emptied(), explored, looked, "", null, GridShape.SQUARES)
                .playerView(wall, List.of(wall));

        assertThat(unseen).isNull();
        assertThat(seen).isNotNull();
        assertThat(seen.kind()).isEqualTo(WallKind.WALL);
    }
}
