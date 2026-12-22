package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;

/** The rules of each kind of wall: which open, and which stop the PCs' sight. */
class WallKindTests {

    @ParameterizedTest(name = "{0}: {1}")
    @CsvSource({"WALL, false", "DOOR, true", "SECRET_DOOR, false", "WINDOW, true"})
    void doorsAndWindowsAreDoorsOrWindows_secretDoorsAreNot(WallKind kind, boolean doorOrWindow) {
        assertThat(kind.isDoorOrWindow()).isEqualTo(doorOrWindow);
    }

    @ParameterizedTest(name = "{0} revealed {1}: opens {2}")
    @CsvSource({
            "WALL, false, false",
            "WALL, true, false",
            "DOOR, false, true",
            "WINDOW, false, true",
            "SECRET_DOOR, false, false",
            "SECRET_DOOR, true, true",
    })
    void doorsWindowsAndRevealedSecretDoorsOpen(WallKind kind, boolean revealed, boolean opens) {
        assertThat(kind.opens(revealed)).isEqualTo(opens);
    }

    @ParameterizedTest(name = "{0} revealed {1} open {2}: blocks {3}")
    @CsvSource({
            "WALL, false, true, true",
            "DOOR, false, false, true",
            "DOOR, false, true, false",
            "WINDOW, false, true, false",
            "SECRET_DOOR, false, true, true", // not found yet: a wall, however it was left
            "SECRET_DOOR, true, false, true",
            "SECRET_DOOR, true, true, false",
    })
    void everythingButAnOpenDoorOrWindowBlocksSight(WallKind kind, boolean revealed, boolean open, boolean blocks) {
        assertThat(kind.blocksVision(revealed, open)).isEqualTo(blocks);
    }
}
