package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** What a wall stops: the PCs' sight, and the players' tokens on a map whose walls stop them. */
class WallTests {

    private static Wall wall(WallKind kind, boolean open, boolean revealed) {
        Wall wall = new Wall(UUID.randomUUID(), UUID.randomUUID(), 0, 0, 70, 0, kind);
        wall.setDoorOpen(open);
        wall.setRevealed(revealed);
        return wall;
    }

    @ParameterizedTest(name = "{0} open {1} revealed {2}: {3}")
    @CsvSource({
            "WALL, false, false, true",
            "DOOR, false, false, true",
            "DOOR, true, false, false",
            "WINDOW, false, false, true",
            "WINDOW, true, false, true",       // climbing through is the GM's to allow
            "SECRET_DOOR, false, false, true", // not found: a wall
            "SECRET_DOOR, true, true, false",  // found and opened: a door
            "SECRET_DOOR, false, true, true",
    })
    void wallsClosedDoorsSecretDoorsAndWindowsStopTokens_openDoorsLetThemThrough(WallKind kind, boolean open,
                                                                                  boolean revealed, boolean stops) {
        assertThat(wall(kind, open, revealed).blocksTokens()).isEqualTo(stops);
    }

    @ParameterizedTest(name = "{0} open {1} revealed {2}: openable {3}, blocks {4}")
    @CsvSource({
            "WALL, false, false, false, true",
            "DOOR, false, false, true, true",
            "DOOR, true, false, true, false",
            "WINDOW, true, false, true, false",
            "SECRET_DOOR, true, false, false, true", // not found yet: a wall, however it was left
            "SECRET_DOOR, false, true, true, true",
            "SECRET_DOOR, true, true, true, false",
    })
    void onlyDoorsWindowsAndFoundSecretDoorsOpen_andOnlyOpenOnesLetSightThrough(WallKind kind, boolean open,
                                                                                 boolean revealed, boolean openable,
                                                                                 boolean blocks) {
        Wall wall = wall(kind, open, revealed);

        assertThat(wall.isOpenable()).isEqualTo(openable);
        assertThat(wall.blocksVision()).isEqualTo(blocks);
    }

    @Test
    void aWallOfNoKindYetIsAPlainWall() {
        Wall wall = new Wall();
        wall.setDoorOpen(true);

        assertThat(wall.isOpenable()).isFalse();
        assertThat(wall.blocksVision()).isTrue();
        assertThat(wall.blocksTokens()).isTrue();
    }
}
