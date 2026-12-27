package se.eris.rrpg.remoterpg.generator;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** The first messages, none of them too long, and how many more there were. */
class MessagesTests {

    private final Messages messages = new Messages();

    @Test
    void asManyAsItTakesAreGivenAsTheyAre() {
        for (int i = 1; i <= Messages.MOST; i++) {
            messages.add("message " + i);
        }

        assertThat(messages.list()).hasSize(Messages.MOST).last().isEqualTo("message " + Messages.MOST);
    }

    @Test
    void theRestAreCounted() {
        for (int i = 1; i <= Messages.MOST + 7; i++) {
            messages.add("message " + i);
        }

        assertThat(messages.list()).hasSize(Messages.MOST + 1).last().isEqualTo("and 7 more");
    }

    @Test
    void aLongTextIsCut_butNotInsideACharacter() {
        String dragon = Character.toString(0x1F409);

        assertThat(Messages.cut("abcdef", 6)).isEqualTo("abcdef");
        assertThat(Messages.cut("abcdefg", 6)).isEqualTo("abcde\u2026");
        assertThat(Messages.cut("abcd" + dragon + "g", 6)).isEqualTo("abcd\u2026");
        assertThat(Messages.cut("abc" + dragon + "gh", 6)).isEqualTo("abc" + dragon + "\u2026");
    }
}
