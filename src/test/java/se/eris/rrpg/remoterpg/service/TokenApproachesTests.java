package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.BoardPoint;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Where the tokens standing on walls came from: kept while they stand there, for the spot they stand on. */
class TokenApproachesTests {

    /** A door down the board at x = 210. */
    private static final List<Segment> DOOR = List.of(new Segment(210, 70, 210, 140));
    private static final BoardPoint LEFT = new BoardPoint(105, 105);
    private static final BoardPoint IN_THE_DOORWAY = new BoardPoint(210, 105);

    private static final UUID MAP = UUID.randomUUID();

    private final TokenApproaches approaches = new TokenApproaches();
    private final UUID token = UUID.randomUUID();

    @Test
    void aTokenThatStepsOntoAWall_cameFromWhereItWas_forTheSpotItStandsOnOnly() {
        approaches.moved(token, MAP, LEFT, IN_THE_DOORWAY, DOOR);

        assertThat(approaches.cameFrom(token, IN_THE_DOORWAY)).isEqualTo(LEFT);
        // Put somewhere else without a move (a new grid, say), it is not known where it came from.
        assertThat(approaches.cameFrom(token, new BoardPoint(210, 120))).isNull();
        assertThat(approaches.cameFrom(UUID.randomUUID(), IN_THE_DOORWAY)).isNull();
    }

    @Test
    void goingAlongTheWallKeepsWhereItCameFrom_steppingOffForgetsIt() {
        approaches.moved(token, MAP, LEFT, IN_THE_DOORWAY, DOOR);
        BoardPoint further = new BoardPoint(210, 140);

        approaches.moved(token, MAP, IN_THE_DOORWAY, further, DOOR);
        assertThat(approaches.cameFrom(token, further)).isEqualTo(LEFT);

        approaches.moved(token, MAP, further, new BoardPoint(315, 140), DOOR);
        assertThat(approaches.kept()).isZero();
    }

    @Test
    void aTokenOnNoWallIsNotKept_andAGoneOneIsForgotten() {
        approaches.moved(token, MAP, LEFT, new BoardPoint(175, 105), DOOR);
        assertThat(approaches.kept()).isZero();

        approaches.moved(token, MAP, LEFT, IN_THE_DOORWAY, DOOR);
        approaches.forget(token);

        assertThat(approaches.kept()).isZero();
        assertThat(approaches.cameFrom(token, IN_THE_DOORWAY)).isNull();
    }

    @Test
    void theTokensOfADeletedMapAreForgotten_thoseOfOtherMapsKept() {
        UUID other = UUID.randomUUID();
        UUID elsewhere = UUID.randomUUID();
        approaches.moved(token, MAP, LEFT, IN_THE_DOORWAY, DOOR);
        approaches.moved(other, elsewhere, LEFT, IN_THE_DOORWAY, DOOR);

        approaches.forgetMaps(List.of(MAP));

        assertThat(approaches.cameFrom(token, IN_THE_DOORWAY)).isNull();
        assertThat(approaches.cameFrom(other, IN_THE_DOORWAY)).isEqualTo(LEFT);
        assertThat(approaches.kept()).isEqualTo(1);
    }
}
