package se.eris.rrpg.remoterpg.generator;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class VariableContextTests {

    @Test
    void namesAreCaseSensitive() {
        VariableContext context = VariableContext.newInstance();
        context.put("STO", 12);

        assertThat(context.get("STO")).contains(12);
        assertThat(context.get("sto")).isEmpty();
    }

    @Test
    void aNullNameIsIgnored() {
        VariableContext context = VariableContext.newInstance();
        context.put(null, 1);

        assertThat(context.toString()).isEqualTo("[]");
    }

    @Nested
    @DisplayName("A child scope")
    class Child {

        private final VariableContext parent = VariableContext.newInstance();
        private final VariableContext child = parent.child();

        @Test
        void readsItsParentsVariables() {
            parent.put("sto", 14);

            assertThat(child.get("sto")).contains(14);
        }

        @Test
        void seesWhatTheParentSetsLater() {
            VariableContext early = parent.child();
            parent.put("late", 1);

            assertThat(early.get("late")).contains(1);
        }

        @Test
        void keepsWhatItSetsToItself() {
            child.put("x", 1);

            assertThat(child.get("x")).contains(1);
            assertThat(parent.get("x")).isEmpty();
        }

        @Test
        void hidesItsParentsValueWithItsOwn() {
            parent.put("n", 1);
            child.put("n", 2);

            assertThat(child.get("n")).contains(2);
            assertThat(parent.get("n")).contains(1);
        }

        @Test
        void siblingsDoNotSeeEachOther() {
            VariableContext sibling = parent.child();
            child.put("x", 1);

            assertThat(sibling.get("x")).isEmpty();
        }

        @Test
        void readsThroughEveryLevel() {
            parent.put("a", 1);
            VariableContext grandchild = child.child();

            assertThat(grandchild.get("a")).contains(1);
            assertThat(grandchild.get("missing")).isEmpty();
        }

        @Test
        void showsItsScopesInOrder() {
            parent.put("a", 1);
            child.put("b", 2);

            assertThat(child.toString()).isEqualTo("[b] < [a]");
        }
    }
}
