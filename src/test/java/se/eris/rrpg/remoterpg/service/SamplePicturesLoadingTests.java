package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.domain.ImageData;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.dto.SamplePictureDto;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * How the sample pictures are read from their folders (the test resources' {@code sample-pictures-odd} and
 * {@code sample-pictures-twice}): a file that is not a sample is left out, and two samples of one name stop the start.
 */
class SamplePicturesLoadingTests {

    @Test
    void leavesOutWhatIsNoSample() {
        SamplePictures samples = new SamplePictures(null, "classpath*:sample-pictures-odd/*/*.webp");

        // Left out: a name with capitals and an underscore, a folder that is neither tokens nor backgrounds, a PNG
        // named .webp, and a WebP whose size cannot be read.
        assertThat(samples.list()).containsExactly(
                new SamplePictureDto("small-wizard", "Small wizard", ImageType.TOKEN, "image/webp", 4, 4,
                        List.of()));
    }

    @Test
    void twoOfOneNameAreAnError() {
        assertThatThrownBy(() -> new SamplePictures(null, "classpath*:sample-pictures-twice/*/*.webp"))
                .hasMessage("Two sample pictures called same");
    }

    @Test
    void knowsASampleByWhatAnUploadOfItsFileIsStoredAs() {
        SamplePictures samples = new SamplePictures(null, "classpath*:sample-pictures-odd/*/*.webp");

        assertThat(samples.keyOf(ImageData.sha256(PictureOnly.of(samples.data("small-wizard")))))
                .contains("small-wizard");
        assertThat(samples.keyOf(ImageData.sha256(new byte[1]))).isEmpty();
    }

    @ParameterizedTest
    @CsvSource({"river-crossing, River crossing", "wizard, Wizard", "goblin-chief-2, Goblin chief 2"})
    void namesASampleByItsKey(String key, String name) {
        assertThat(SamplePictures.name(key)).isEqualTo(name);
    }
}
