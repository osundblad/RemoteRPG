package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.SheetGear;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WeaponStats;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** What a changed sheet puts on its tokens and shows, worked out from the campaign's derived values. */
class SheetProjectionTests {

    private final TokenRepository tokens = mock(TokenRepository.class);
    private final GeneratorService generator = mock(GeneratorService.class);
    private final SheetProjection projection = new SheetProjection(tokens, generator, mock(TokenCache.class));

    /**
     * The weapons on the tokens, the GM's sheet and the players' sheet all have the derived values: they are worked
     * out once, so the tables they roll on are asked for once.
     */
    @Test
    void aChangeWorksOutTheDerivedValuesOnce() {
        UUID project = UUID.randomUUID();
        GameSession session = new GameSession("Campaign", "ABCDEF");
        session.setRules(CampaignRules.DEFAULT
                .withDerivedValues(List.of(new DerivedValue("Bonus", "weapons", "$[bonus]")))
                .withTablesProjectIds(List.of(project)));
        when(generator.tablesOf(List.of(project))).thenReturn(List.of(JsonMapper.builder().build()
                .readValue("{\"name\": \"bonus\", \"entries\": [{\"result\": \"+T4\"}]}", TableJson.class)
                .toModel()));
        Token token = new Token(session.getId(), UUID.randomUUID(), TokenType.PC, "Hero", 0, 0, "#aabbcc", null,
                null);
        when(tokens.findByCharacterId(session.getId(), token.getCharacterId())).thenReturn(List.of(token));
        when(tokens.save(any())).thenAnswer(saved -> saved.getArgument(0));
        CharacterSheet sheet = new CharacterSheet(token.getCharacterId(), session.getId());
        sheet.setGear(List.of(new SheetGear(UUID.randomUUID(), "Sword", true, null,
                new WeaponStats("1T8{Bonus}", "Svärd", null, null))));

        CharacterSheets.Change change = projection.change(
                new SheetCampaign(session, List.of(), new SheetCampaign.Tables(List.of(), Map.of())),
                token.getCharacterId(), sheet, false);

        verify(generator, times(1)).tablesOf(List.of(project));
        assertThat(token.getWeapons().getFirst().getStats().damage()).isEqualTo("1T8+T4");
        assertThat(change.sheet().sheet().values()).extracting(CharacterSheetDto.Value::value).containsExactly("+T4");
        assertThat(change.playerSheet().sheet().values()).extracting(CharacterSheetDto.Value::value)
                .containsExactly("+T4");
    }
}
