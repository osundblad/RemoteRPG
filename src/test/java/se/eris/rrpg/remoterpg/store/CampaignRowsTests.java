package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;

/** A campaign's state is never changed: a commit makes a new one, sharing the groups it did not change. */
class CampaignRowsTests {

    private final GameSession session = new GameSession("Campaign", "JOIN");
    private final UUID mapA = UUID.randomUUID();
    private final UUID mapB = UUID.randomUUID();
    private final Wall wall = new Wall(session.getId(), mapA, 0, 0, 1, 1, WallKind.WALL);
    private final Wall other = new Wall(session.getId(), mapB, 0, 0, 1, 1, WallKind.DOOR);
    private final CampaignRows rows = UnitOfWorkTests.rows(session.getId(),
            Map.of(Kinds.GAME_SESSION, List.of(session), Kinds.WALL, List.of(wall, other)));

    @Test
    void thingsAreFoundByIdAndByGroup() {
        assertThat(rows.get(Kinds.WALL, wall.getId())).isEqualTo(Kinds.WALL.toStored().apply(wall));
        assertThat(rows.group(Kinds.WALL, mapA)).hasSize(1);
        assertThat(rows.all(Kinds.WALL)).hasSize(2);
        assertThat(rows.count(Kinds.WALL)).isEqualTo(2);
        assertThat(rows.get(Kinds.TOKEN, wall.getId())).isNull();
        assertThat(rows.group(Kinds.TOKEN, mapA)).isEmpty();
    }

    @Test
    void aChangeMakesANewStateWithAHigherVersion_andLeavesTheOldOneAsItWas() {
        Wall moved = Kinds.WALL.toEntity().apply(rows.get(Kinds.WALL, wall.getId()));
        moved.setMapId(mapB);
        CampaignRows after = rows.with(Map.of(Kinds.WALL, Map.of(wall.getId(), Kinds.WALL.toStored().apply(moved))));

        assertThat(after.version()).isEqualTo(rows.version() + 1);
        assertThat(after.group(Kinds.WALL, mapA)).isEmpty();
        assertThat(after.group(Kinds.WALL, mapB)).hasSize(2);
        assertThat(rows.group(Kinds.WALL, mapA)).hasSize(1);

        Map<UUID, Stored> gone = new HashMap<>();
        gone.put(other.getId(), null);
        CampaignRows fewer = after.with(Map.of(Kinds.WALL, gone));
        assertThat(fewer.ids(Kinds.WALL)).containsExactly(wall.getId());
        assertThat(fewer.get(Kinds.WALL, other.getId())).isNull();
        assertThat(rows.with(Map.of(Kinds.WALL, Map.of()))).isSameAs(rows);
    }

    @Test
    void aCharacterIsTheCampaignsWhenOneOfItsTokensIs() {
        Token token = new Token(session.getId(), mapA, TokenType.NPC, "Orc", 0, 0, "#00ff00", null, null);
        CampaignRows withToken = rows.with(Map.of(Kinds.TOKEN,
                Map.of(token.getId(), Kinds.TOKEN.toStored().apply(token))));

        assertThat(withToken.hasCharacter(token.getCharacterId())).isTrue();
        assertThat(withToken.hasCharacter(wall.getId())).isFalse();
        assertThat(rows.hasCharacter(token.getCharacterId())).isFalse();
    }

    @Test
    void whatIsWorkedOutFromAStateIsMadeOnce() {
        AtomicInteger made = new AtomicInteger();
        assertThat(rows.<Integer>view("walls", made::incrementAndGet)).isEqualTo(1);
        assertThat(rows.<Integer>view("walls", made::incrementAndGet)).isEqualTo(1);
        assertThat(rows.<Integer>view("other", made::incrementAndGet)).isEqualTo(2);
    }
}
