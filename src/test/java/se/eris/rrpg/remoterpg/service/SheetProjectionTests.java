package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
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
import se.eris.rrpg.remoterpg.generator.engine.RollBudget;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.store.PlayState;
import tools.jackson.databind.json.JsonMapper;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** What a changed sheet puts on its tokens and shows, worked out from the campaign's derived values. */
class SheetProjectionTests {

    private final TokenRepository tokens = mock(TokenRepository.class);
    private final GeneratorRolls generator = mock(GeneratorRolls.class);
    private final SheetProjection projection = new SheetProjection(tokens, generator, mock(TokenCache.class));
    private final UUID project = UUID.randomUUID();
    private final GameSession session = new GameSession("Campaign", "ABCDEF");

    @BeforeEach
    void setUp() {
        session.setRules(CampaignRules.DEFAULT
                .withDerivedValues(List.of(new DerivedValue("Bonus", "weapons", "$[bonus]")))
                .withTablesProjectIds(List.of(project)));
        when(generator.tablesOf(List.of(project))).thenReturn(List.of(JsonMapper.builder().build()
                .readValue("{\"name\": \"bonus\", \"entries\": [{\"result\": \"+T4\"}]}", TableJson.class)
                .toModel()));
        when(tokens.save(any())).thenAnswer(saved -> saved.getArgument(0));
    }

    /** A token of the character, the only one {@link TokenRepository#findByCharacterId} finds. */
    private Token token(UUID characterId) {
        Token token = new Token(session.getId(), UUID.randomUUID(), TokenType.PC, "Hero", 0, 0, "#aabbcc", null,
                null);
        token.setCharacterId(characterId);
        when(tokens.findByCharacterId(session.getId(), characterId)).thenReturn(List.of(token));
        return token;
    }

    /** A sheet with a weapon whose damage reads the derived value Bonus. */
    private CharacterSheet sheet(UUID characterId) {
        CharacterSheet sheet = new CharacterSheet(characterId, session.getId());
        sheet.setGear(List.of(new SheetGear(UUID.randomUUID(), "Sword", true, null,
                new WeaponStats("1T8{Bonus}", "Svärd", null, null))));
        return sheet;
    }

    private SheetCampaign campaign() {
        return new SheetCampaign(session, List.of(), new SheetCampaign.Tables(List.of(), Map.of()));
    }

    /**
     * The weapons on the tokens, the GM's sheet and the players' sheet all have the derived values: they are worked
     * out once, so the tables they roll on are asked for once.
     */
    @Test
    void aChangeWorksOutTheDerivedValuesOnce() {
        Token token = token(UUID.randomUUID());
        CharacterSheet sheet = sheet(token.getCharacterId());

        CharacterSheets.Change change = projection.change(campaign(), token.getCharacterId(), sheet, false);

        verify(generator, times(1)).tablesOf(List.of(project));
        assertThat(token.getWeapons().getFirst().getStats().damage()).isEqualTo("1T8+T4");
        assertThat(change.sheet().sheet().values()).extracting(CharacterSheetDto.Value::value).containsExactly("+T4");
        assertThat(change.playerSheet().sheet().values()).extracting(CharacterSheetDto.Value::value)
                .containsExactly("+T4");
    }

    /**
     * Every sheet a command works out against one campaign shares one time limit, so a command over all the sheets
     * holds the campaign's turn no longer than one sheet may: once it is up, the next sheet's value has the problem in
     * place of a value. The next command has a time limit of its own.
     */
    @Test
    void theSheetsOfOneCommandShareOneTimeLimit() {
        AtomicLong clock = new AtomicLong();
        SheetCampaign campaign = new SheetCampaign(session, List.of(), new SheetCampaign.Tables(List.of(), Map.of()),
                new SheetCampaign.DerivedBudget(new RollBudget.Output(Duration.ofNanos(100), clock::get)));
        UUID first = token(UUID.randomUUID()).getCharacterId();
        UUID second = token(UUID.randomUUID()).getCharacterId();

        CharacterSheets.Change inTime = projection.change(campaign, first, sheet(first), false);
        clock.addAndGet(1_000);
        CharacterSheets.Change late = projection.change(campaign, second, sheet(second), false);

        assertThat(inTime.sheet().sheet().values()).extracting(CharacterSheetDto.Value::value).containsExactly("+T4");
        assertThat(late.sheet().sheet().values()).singleElement().satisfies(value -> {
            assertThat(value.value()).isNull();
            assertThat(value.error()).contains("took more than");
        });
        assertThat(projection.change(campaign(), second, sheet(second), false).sheet().sheet().values())
                .extracting(CharacterSheetDto.Value::value).containsExactly("+T4");
    }

    @Test
    void aCampaignKeepsOneBudgetForItsDerivedValues() {
        SheetCampaign campaign = campaign();

        assertThat(campaign.derivedBudget()).isSameAs(campaign.derivedBudget())
                .isNotSameAs(campaign().derivedBudget());
    }

    /**
     * Putting the wounds on every token again works out the weapons of a character once, however many tokens (copies)
     * it has: its derived values, and so the tables they roll on, are asked for once.
     */
    @Test
    void refreshingTheWoundsWorksOutEachCharactersWeaponsOnce() {
        CharacterSheetRepository sheets = mock(CharacterSheetRepository.class);
        SheetCampaigns campaigns = mock(SheetCampaigns.class);
        CharacterSheets characterSheets = new CharacterSheets(sheets, mock(GameSessionRepository.class), tokens,
                mock(CampaignGears.class), campaigns, projection, mock(TokenCache.class), mock(PlayState.class));
        UUID characterId = UUID.randomUUID();
        List<Token> copies = List.of(token(characterId), token(characterId), token(characterId));
        when(sheets.findBySessionId(session.getId())).thenReturn(List.of(sheet(characterId)));
        when(tokens.findBySessionId(session.getId())).thenReturn(copies);
        when(campaigns.load(session.getId())).thenReturn(campaign());

        assertThat(characterSheets.refreshWounds(session.getId())).hasSize(3);

        verify(generator, times(1)).tablesOf(List.of(project));
        assertThat(copies).allSatisfy(t -> assertThat(t.getWeapons().getFirst().getStats().damage())
                .isEqualTo("1T8+T4"));
    }
}
