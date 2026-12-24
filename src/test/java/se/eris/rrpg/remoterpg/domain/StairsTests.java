package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.store.JsonColumn;

import static org.assertj.core.api.Assertions.assertThat;

/** The tags of stairs, and how they are kept with an object. */
class StairsTests {

    private static ObjectAttributes read(String json) {
        return JsonColumn.OBJECT_ATTRIBUTES.read(json);
    }

    @Test
    void aTagIsTheSameInUpperAndLowerCase_andHoweverItsAccentsAreWritten() {
        assertThat(Stairs.key(" a1 ")).isEqualTo(Stairs.key("A1"));
        assertThat(Stairs.key("\u00e5")).isEqualTo(Stairs.key("A\u030a"));
    }

    @Test
    void anOrdinaryObjectKeepsNothing_andStairsOnlyTheWaysTheyHave() {
        assertThat(JsonColumn.OBJECT_ATTRIBUTES.write(ObjectAttributes.NONE)).isNull();
        assertThat(JsonColumn.OBJECT_ATTRIBUTES.write(new ObjectAttributes(Stairs.NONE))).isNull();
        assertThat(read(null)).isEqualTo(ObjectAttributes.NONE);

        ObjectAttributes attributes = new ObjectAttributes(new Stairs(new Stairs.Way("B"), null));
        String json = JsonColumn.OBJECT_ATTRIBUTES.write(attributes);

        assertThat(json).isEqualTo("{\"stairs\":{\"up\":{\"tag\":\"B\"}}}");
        assertThat(read(json)).isEqualTo(attributes);
    }

    @Test
    void whatALaterVersionKeepsIsLeftOut() {
        assertThat(read("{\"stairs\":{\"down\":{\"tag\":\"A\",\"map\":\"x\"}},\"trap\":true}"))
                .isEqualTo(new ObjectAttributes(new Stairs(null, new Stairs.Way("A"))));
    }
}
