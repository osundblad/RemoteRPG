package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** A picture that becomes a map's background gives the board its size, from the top left corner. */
class GameMapPictureTests {

    @Test
    void thePictureBecomesTheBackground_andTheBoardItsSizeAgain() {
        GameMap map = new GameMap(UUID.randomUUID(), "Cave", 0, true);
        map.setImageOffsetX(30);
        map.setImageOffsetY(-40);
        map.setOriginX(-700);
        map.setOriginY(350);
        UUID picture = UUID.randomUUID();

        map.becomePicture(picture, 0.5, 1400, 700);

        assertThat(map.getMapImageId()).isEqualTo(picture);
        assertThat(map.getImageScale()).isEqualTo(0.5);
        assertThat(new int[]{map.getImageOffsetX(), map.getImageOffsetY(), map.getOriginX(), map.getOriginY(),
                map.getWorldWidth(), map.getWorldHeight()}).containsExactly(0, 0, 0, 0, 1400, 700);
    }
}
