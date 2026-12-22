package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Whether a token is in any of some campaign states. */
class TokenStatesTests {

    @Test
    void itIsInAnyOfTheStatesItHas_andInNoneOfOthersOrOfNone() {
        UUID stunned = UUID.randomUUID();
        UUID prone = UUID.randomUUID();
        Token token = new Token(UUID.randomUUID(), UUID.randomUUID(), TokenType.NPC, "Goblin", 0, 0, "#00ff00", null,
                null);
        token.setStates(List.of(new TokenState(stunned, null)));

        assertThat(token.inAnyState(Set.of(prone, stunned))).isTrue();
        assertThat(token.inAnyState(Set.of(prone))).isFalse();
        assertThat(token.inAnyState(Set.of())).isFalse();
    }
}
