package se.eris.rrpg.remoterpg.generator;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.generator.engine.Attributes;
import se.eris.rrpg.remoterpg.generator.engine.DiceExpression;
import se.eris.rrpg.remoterpg.generator.engine.RollResult;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;

import static org.assertj.core.api.Assertions.assertThat;

class FormFillerTests {

    private final List<FormFiller.Roll> rolls = new ArrayList<>();

    /** Rolls number n give "table n" with the attribute effekt "e n" and "f n". */
    private final Function<FormFiller.Roll, RollResult> roller = roll -> {
        rolls.add(roll);
        int n = rolls.size();
        return new RollResult(roll.table() + " " + n,
                Attributes.from(Map.of("effekt", List.of("e" + n, "f" + n))));
    };

    private String fill(String text) {
        return FormFiller.fill(text, roller, (expression, context) -> DiceExpression.evaluate(expression, range -> range, context));
    }

    @Test
    void tagsOfATableShareOneRoll() {
        assertThat(fill("A $[vapen.result] with a $[vapen.effekt] edge, $[vapen]"))
                .isEqualTo("A vapen 1 with a e1, f1 edge, vapen 1");
        assertThat(rolls).hasSize(1);
    }

    @Test
    void aLabelledTagIsARollOfItsOwn() {
        assertThat(fill("$[vapen] $[vapen#2] $[vapen#2.effekt] $[vapen.effekt]"))
                .isEqualTo("vapen 1 vapen 2 e2, f2 e1, f1");
    }

    @Test
    void parametersComeFromTheFirstTagThatHasAny() {
        fill("$[vapen.effekt] $[vapen race:elf, magic] $[vapen#b magic]");

        assertThat(rolls).containsExactly(new FormFiller.Roll("vapen", List.of("race:elf", "magic")),
                new FormFiller.Roll("vapen", List.of("magic")));
    }

    @Test
    void anUnknownAttributeIsEmpty() {
        assertThat(fill("[$[vapen.nothing]]")).isEqualTo("[]");
    }

    @Test
    void expressionsAreEvaluatedAtEveryTag() {
        assertThat(fill("hp: ${nd(3, 6)}, ${d(4) + 1}")).isEqualTo("hp: 18, 5");
    }

    @Test
    void variablesAreSetAndUsed() {
        assertThat(fill("FYS: ${fys=nd(3,6)} == ${$fys}")).isEqualTo("FYS: 18 == 18");
    }

    @Test
    void missingVariablesAreIgnored() {
        assertThat(fill("FYS: ${nd(3,6)} == ${$fys}")).isEqualTo("FYS: 18 == ${$fys}");
    }

    @Test
    void variableUsedBeforeDeclaration() {
        assertThat(fill("FYS: ${$fys} == ${fys=nd(3,6)}")).isEqualTo("FYS: 18 == 18");
    }

    @Test
    void doubleDollarsAreLiteral() {
        assertThat(fill("$$[vapen] $${x} $$ $5 [a] {b}")).isEqualTo("$[vapen] ${x} $$ $5 [a] {b}");
        assertThat(rolls).isEmpty();
    }

    @Test
    void unreadableTagsStayAsTheyAre() {
        assertThat(fill("$[no-table] $[] ${} $[open")).isEqualTo("$[no-table] $[] ${} $[open");
    }

    @Test
    void validationFindsWhatIsWrong() {
        String form = """
                name: $[namn]
                weapon: $[vapen race:elf] $[vapen race:orc]
                hp: ${nd(3,}
                odd: $[a-b]
                open: ${d(6)
                """;

        assertThat(FormFiller.validate(form, Set.of("vapen")))
                .anySatisfy(w -> assertThat(w).contains("Line 5").contains("never closed"))
                .anySatisfy(w -> assertThat(w).contains("Line 4").contains("$[a-b] is not a roll"))
                .anySatisfy(w -> assertThat(w).contains("race:elf"))
                .anySatisfy(w -> assertThat(w).startsWith("${nd(3,}"))
                .anySatisfy(w -> assertThat(w).isEqualTo("There is no table called namn"))
                .hasSize(5);
        assertThat(FormFiller.validate("type: PC\nname: $[namn] ${d(6)}", Set.of("namn"))).isEmpty();
    }
}
