package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** The cache of a campaign's tokens: by map in the order made, with their characters' descriptions (how it is kept is {@link CampaignCacheTests}'). */
class TokenCacheTests {

    private final TokenRepository tokens = mock(TokenRepository.class);
    private final CharacterSheetRepository sheets = mock(CharacterSheetRepository.class);
    private final GameSessionRepository sessions = mock(GameSessionRepository.class);
    private final TokenCache cache = new TokenCache(tokens, sheets, sessions, mock(PlatformTransactionManager.class));

    private final UUID campaign = UUID.randomUUID();
    private final UUID other = UUID.randomUUID();
    private final UUID map = UUID.randomUUID();
    private final Token orc = new Token(campaign, map, TokenType.NPC, "Orc", 10, 20, "#00ff00", null, null);
    private final Token elf = new Token(campaign, map, TokenType.PC, "Elf", 30, 40, "#ff0000", null, null);

    {
        // Made one after the other: the same instant would leave the order to their random ids.
        ReflectionTestUtils.setField(orc, "createdAt", Instant.parse("2026-01-01T10:00:00Z"));
        ReflectionTestUtils.setField(elf, "createdAt", Instant.parse("2026-01-01T10:00:01Z"));
        when(sessions.existsById(any())).thenReturn(false);
        when(sessions.existsById(campaign)).thenReturn(true);
        when(sessions.existsById(other)).thenReturn(true);
        when(tokens.findBySessionId(campaign)).thenReturn(List.of(orc, elf));
        when(tokens.findBySessionId(other)).thenReturn(List.of());
        CharacterSheet sheet = new CharacterSheet(elf.getCharacterId(), campaign);
        sheet.setDescription("Brave");
        when(sheets.findBySessionId(campaign)).thenReturn(List.of(sheet));
    }

    @Test
    void aCampaignIsReadOnce_withItsDescriptions_byMapInTheOrderMade() {
        assertThat(cache.onMap(campaign, map)).extracting(TokenDto::label, TokenDto::description)
                .containsExactly(org.assertj.core.groups.Tuple.tuple("Orc", ""),
                        org.assertj.core.groups.Tuple.tuple("Elf", "Brave"));
        cache.all(campaign);
        cache.token(campaign, map, elf.getId());
        assertThat(cache.descriptionOf(campaign, elf.getCharacterId())).isEqualTo("Brave");

        assertThat(cache.loads()).isOne();
        assertThat(cache.onMap(campaign, UUID.randomUUID())).isEmpty();
    }

    @Test
    void aTokenTakesTheDescriptionSetOnIt_elseItsCharactersAsSaved() {
        assertThat(cache.dto(elf).description()).isEqualTo("Brave");
        elf.setDescription("Braver");
        assertThat(cache.dto(elf).description()).isEqualTo("Braver");
        assertThat(cache.dto(orc).description()).isEmpty();
    }

    @Test
    void whatIsCommittedIsKeptEvenFromATransactionThatWrites() {
        TransactionSynchronizationManager.setActualTransactionActive(true);
        try {
            assertThat(cache.committedOnMap(campaign, map)).hasSize(2);
            assertThat(cache.kept()).isOne();
        } finally {
            TransactionSynchronizationManager.setActualTransactionActive(false);
        }
    }
}
