package se.eris.rrpg.remoterpg;

import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.CopyTokensCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.UndoService;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A campaign's tokens are read once for its boards, and every change shows in the next board read: the cache of
 * them never shows a token as it was.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "spring.jpa.properties.hibernate.generate_statistics=true")
class TokenCacheSpringTests {

    @Autowired
    SessionService sessions;
    @Autowired
    MapService maps;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    CharacterSheets sheets;
    @Autowired
    UndoService undo;
    @Autowired
    EntityManagerFactory factory;

    UUID sessionId;
    UUID first;
    UUID second;
    ParticipantPrincipal gm;
    UUID orc;

    private long tokenLoads() {
        Statistics statistics = factory.unwrap(SessionFactory.class).getStatistics();
        return statistics.getEntityStatistics(Token.class.getName()).getLoadCount();
    }

    private List<TokenDto> tokensOn(UUID mapId) {
        BoardSnapshot snapshot = sessions.snapshot(gm, sessionId);
        return snapshot.maps().stream().filter(m -> m.id().equals(mapId)).findFirst().orElseThrow().tokens();
    }

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Cached", "GM"));
        sessionId = info.sessionId();
        gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
        first = sessions.snapshot(gm, sessionId).maps().getFirst().id();
        second = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();
        orc = tokenCommands.addToken(gm, sessionId, first, new AddTokenCommand(TokenType.NPC, "Orc", "Smelly", 10, 10,
                "#00ff00", null, null)).token().id();
        for (int i = 0; i < 4; i++) {
            tokenCommands.addToken(gm, sessionId, first,
                    new AddTokenCommand(TokenType.NPC, "Goblin " + i, null, 20 * i, 30, "#00ff00", null, null));
            tokenCommands.addToken(gm, sessionId, second,
                    new AddTokenCommand(TokenType.NPC, "Rat " + i, null, 20 * i, 30, "#00ff00", null, null));
        }
    }

    @Test
    void aCampaignsTokensAreReadOnceForEveryMapOfItsBoard_untilOneChanges() {
        tokensOn(first); // fills the cache
        long before = tokenLoads();

        assertThat(tokensOn(first)).hasSize(5);
        assertThat(tokensOn(second)).hasSize(4);
        assertThat(tokenLoads()).isEqualTo(before);

        tokenCommands.moveToken(gm, sessionId, first, new MoveTokenCommand(orc, 200, 210, true));
        assertThat(tokensOn(first)).filteredOn(t -> t.id().equals(orc)).singleElement()
                .extracting(TokenDto::x, TokenDto::y).containsExactly(200.0, 210.0);
    }

    @Test
    void aDescriptionChangedOnTheSheetShowsOnEveryTokenOfTheCharacter() {
        tokensOn(first);
        tokenCommands.copyTokens(gm, sessionId, second, new CopyTokensCommand(List.of(orc), 50, 50));
        assertThat(tokensOn(second)).filteredOn(t -> t.label().equals("Orc")).singleElement()
                .extracting(TokenDto::description).isEqualTo("Smelly");

        sheets.replace(gm, sessionId, orc, new SheetInput(Map.of(), Map.of(), null, null, null, null, null,
                "Very smelly"));

        assertThat(tokensOn(first)).filteredOn(t -> t.label().equals("Orc")).extracting(TokenDto::description)
                .containsExactly("Very smelly");
        assertThat(tokensOn(second)).filteredOn(t -> t.label().equals("Orc")).extracting(TokenDto::description)
                .containsExactly("Very smelly");
    }

    @Test
    void aRemovedTokenGoes_andComesBackWithItsDescriptionWhenUndone() {
        tokensOn(first);
        UUID undoId = UUID.randomUUID();
        tokenCommands.removeToken(gm, sessionId, first, new RemoveTokenCommand(orc, undoId));
        assertThat(tokensOn(first)).extracting(TokenDto::id).doesNotContain(orc);

        assertThat(undo.restore(gm, sessionId, new RestoreCommand(undoId)))
                .extracting(e -> e.token().description()).containsExactly("Smelly");
        assertThat(tokensOn(first)).filteredOn(t -> t.id().equals(orc)).extracting(TokenDto::description)
                .containsExactly("Smelly");
    }

    @Test
    void aDeletedMapsTokensGo() {
        assertThat(sessions.snapshot(gm, sessionId).maps()).hasSize(2);
        maps.removeMap(gm, sessionId, second);
        assertThat(sessions.snapshot(gm, sessionId).maps()).extracting(m -> m.tokens().size()).containsExactly(5);
    }
}
