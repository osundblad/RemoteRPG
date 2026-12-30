package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import se.eris.rrpg.remoterpg.dto.SamplePictureDto;
import se.eris.rrpg.remoterpg.service.SamplePictures;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The image library's labels on the sample pictures (V135): a server with no labels gets a few to start with, once; one
 * that has labels gets none.
 */
@Tag(TestTags.DOCKER)
class SamplePictureLabelsMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    @Test
    void aServerWithNoLabels_getsSome_onEverySample() throws Exception {
        MigrationDatabase empty = db.newDatabase();
        empty.migrate("134");

        empty.migrate("135");

        assertThat(empty.query("SELECT name FROM library_label ORDER BY name", rs -> rs.getString(1)))
                .containsExactly("animal", "dog", "goblin", "hero", "horse", "map", "spirit", "undead");
        assertThat(empty.query("SELECT s.sample_key FROM sample_picture_label s JOIN library_label l"
                + " ON l.id = s.label_id WHERE l.name = 'undead' ORDER BY 1", rs -> rs.getString(1)))
                .containsExactly("ghoul", "skeleton", "zombie");
        // The keys are those of the samples the app has: a misspelled one would label nothing
        List<String> samples = new SamplePictures(null).list().stream().map(SamplePictureDto::key).toList();
        assertThat(empty.query("SELECT DISTINCT sample_key FROM sample_picture_label", rs -> rs.getString(1)))
                .containsExactlyInAnyOrderElementsOf(samples);
    }

    @Test
    void aServerWithLabels_keepsToItsOwn() throws Exception {
        MigrationDatabase used = db.newDatabase();
        used.migrate("134");
        used.execute("INSERT INTO library_label (id, name, created_at) VALUES (gen_random_uuid(), 'Goblin', now())");

        used.migrate("135");

        assertThat(used.query("SELECT name FROM library_label", rs -> rs.getString(1))).containsExactly("Goblin");
        assertThat(used.queryLong("SELECT count(*) FROM sample_picture_label")).isZero();
    }
}
