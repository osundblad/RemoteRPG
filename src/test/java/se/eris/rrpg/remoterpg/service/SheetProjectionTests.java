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
import se.eris.rrpg.remoterpg.domain.TokenWeapon;
import se.eris.rrpg.remoterpg.domain.TokenWound;
import se.eris.rrpg.remoterpg.domain.WeaponStats;
import se.eris.rrpg.remoterpg.domain.WeaponType;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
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
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** What a changed sheet puts on its tokens and shows, worked out from the campaign's derived values. */
class SheetProjectionTests {

    private final TokenRepository tokens = mock(TokenRepository.class);
    private final GeneratorRolls generator = mock(GeneratorRolls.class);
    private final TokenCache tokenCache = mock(TokenCache.class);
    private final SheetProjection projection = new SheetProjection(tokens, generator, tokenCache);
    private final UUID project = UUID.randomUUID();
    private final GameSession session = new GameSession("Campaign", "ABCDEF");

    private final String asker = HeavyWork.keyOf(session.getId(), null);

    @BeforeEach
    void setUp() {
        session.setRules(CampaignRules.DEFAULT
                .withDerivedValues(List.of(new DerivedValue("Bonus", "weapons", "$[bonus]")))
                .withTablesProjectIds(List.of(project)));
        when(generator.tablesOf(List.of(project), asker)).thenReturn(List.of(JsonMapper.builder().build()
                .readValue("{\"name\": \"bonus\", \"entries\": [{\"result\": \"+T4\"}]}", TableJson.class)
                .toModel()));
        when(tokens.save(any())).thenAnswer(saved -> saved.getArgument(0));
        // As the cache gives a token without resources everybody sees: the campaign has none.
        when(tokenCache.dto(any())).thenAnswer(token -> TokenDto.from(token.getArgument(0), null));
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
                new WeaponStats("1T8{Bonus}", "Svärd", null, null, WeaponType.MELEE))));
        return sheet;
    }

    private SheetCampaign campaign() {
        return new SheetCampaign(session, List.of(), new SheetCampaign.Tables(List.of(), Map.of()));
    }

    @Test
    void aTokensWeaponHasDamageNoLongerThanCanBeRolled() {
        Token token = token(UUID.randomUUID());
        CharacterSheet sheet = sheet(token.getCharacterId());
        SheetGear sword = sheet.getGear().getFirst();
        sheet.setGear(List.of(new SheetGear(sword.id(), sword.name(), true, null, new WeaponStats("1T8{Bonus}"
                + "x".repeat(300), "Sv\u00e4rd", null, null, WeaponType.MELEE))));

        projection.change(campaign(), token.getCharacterId(), sheet, false);

        assertThat(token.getWeapons().getFirst().getStats().damage()).hasSize(200).startsWith("1T8+T4xxx");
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

        verify(generator, times(1)).tablesOf(List.of(project), asker);
        assertThat(token.getWeapons().getFirst().getStats().damage()).isEqualTo("1T8+T4");
        assertThat(token.getWeapons().getFirst().getStats().type()).isEqualTo(WeaponType.MELEE);
        assertThat(change.sheet().sheet().values()).extracting(CharacterSheetDto.Value::value).containsExactly("+T4");
        assertThat(change.playerSheet().sheet().values()).extracting(CharacterSheetDto.Value::value)
                .containsExactly("+T4");
    }

    /**
     * Every sheet a command works out against one campaign shares one time limit, so a command over all the sheets
     * holds the campaign's turn no longer than one sheet may: once it is up, the next sheet's value has the problem in
     * place of a value, which says it is the sheets together that took long, and its tokens keep the weapons they
     * show rather than getting the reference as written. The next command has a time limit of its own.
     */
    @Test
    void theSheetsOfOneCommandShareOneTimeLimit() {
        AtomicLong clock = new AtomicLong();
        SheetCampaign campaign = campaign(clock);
        UUID first = token(UUID.randomUUID()).getCharacterId();
        Token secondToken = token(UUID.randomUUID());
        UUID second = secondToken.getCharacterId();
        secondToken.getWeapons().add(new TokenWeapon("Sword", new WeaponStats("1T8+T4", "Svärd", null, null)));

        CharacterSheets.Change inTime = projection.change(campaign, first, sheet(first), false);
        clock.addAndGet(1_000);
        CharacterSheets.Change late = projection.change(campaign, second, sheet(second), false);

        assertThat(inTime.sheet().sheet().values()).extracting(CharacterSheetDto.Value::value).containsExactly("+T4");
        assertThat(late.sheet().sheet().values()).singleElement().satisfies(value -> {
            assertThat(value.value()).isNull();
            assertThat(value.error()).isEqualTo("Not worked out: the campaign's sheets took too long together");
        });
        assertThat(late.tokens()).isEmpty();
        assertThat(secondToken.getWeapons()).extracting(w -> w.getStats().damage()).containsExactly("1T8+T4");
        assertThat(projection.change(campaign(), second, sheet(second), false).sheet().sheet().values())
                .extracting(CharacterSheetDto.Value::value).containsExactly("+T4");
    }

    /** A campaign whose derived values have 100 ns on the clock. */
    private SheetCampaign campaign(AtomicLong clock) {
        return new SheetCampaign(session, List.of(), new SheetCampaign.Tables(List.of(), Map.of()),
                new SheetCampaign.DerivedBudget(new RollBudget.Output(Duration.ofNanos(100), clock::get)));
    }

    /**
     * A token's wounds change, after the time is up, with the weapons it shows: those a value not worked out in time
     * would leave as written are kept. A new token of the character gets them as written, having none to keep.
     */
    @Test
    void woundsAfterTheTimeIsUpKeepTheTokensWeapons() {
        AtomicLong clock = new AtomicLong();
        SheetCampaign campaign = campaign(clock);
        clock.addAndGet(1_000);
        Token token = token(UUID.randomUUID());
        token.getWeapons().add(new TokenWeapon("Sword", new WeaponStats("1T8+T4", "Svärd", null, null)));
        List<TokenWound> wounds = List.of(new TokenWound(SheetProjection.TOTAL_HP, 3, 10));
        CharacterSheet sheet = sheet(token.getCharacterId());

        assertThat(projection.setWounds(token, wounds, projection.tokenWeapons(campaign, sheet))).isNotNull();

        assertThat(token.getWounds()).isEqualTo(wounds);
        assertThat(token.getWeapons()).extracting(w -> w.getStats().damage()).containsExactly("1T8+T4");
        assertThat(projection.weapons(campaign, sheet)).extracting(w -> w.getStats().damage())
                .containsExactly("1T8{Bonus}");
        verify(generator, never()).tablesOf(List.of(project), asker);
    }

    /**
     * The tables the derived values roll on are read once for every sheet a command works out, however large the
     * project (one too large to be kept read between commands is read again for each); the next command reads them
     * again. A failure to read them is the same for every sheet.
     */
    @Test
    void theTablesAreReadOnceForEverySheetOfACommand() {
        SheetCampaign campaign = campaign();
        for (int i = 0; i < 3; i++) {
            UUID characterId = token(UUID.randomUUID()).getCharacterId();
            projection.change(campaign, characterId, sheet(characterId), false);
        }
        verify(generator, times(1)).tablesOf(List.of(project), asker);

        UUID characterId = token(UUID.randomUUID()).getCharacterId();
        projection.change(campaign(), characterId, sheet(characterId), false);
        verify(generator, times(2)).tablesOf(List.of(project), asker);

        when(generator.tablesOf(List.of(project), asker)).thenThrow(new IllegalArgumentException("Unreadable"));
        SheetCampaign failing = campaign();
        for (int i = 0; i < 2; i++) {
            UUID failed = token(UUID.randomUUID()).getCharacterId();
            assertThat(projection.change(failing, failed, sheet(failed), false).sheet().sheet().values())
                    .extracting(CharacterSheetDto.Value::error).containsExactly("Unreadable");
        }
        verify(generator, times(3)).tablesOf(List.of(project), asker);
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
                mock(CampaignGears.class), campaigns, projection, mock(TokenCache.class), mock(PlayState.class),
                TestLimits.asBuilt());
        UUID characterId = UUID.randomUUID();
        List<Token> copies = List.of(token(characterId), token(characterId), token(characterId));
        when(sheets.findBySessionId(session.getId())).thenReturn(List.of(sheet(characterId)));
        when(tokens.findBySessionId(session.getId())).thenReturn(copies);
        when(campaigns.load(session.getId())).thenReturn(campaign());

        assertThat(characterSheets.refreshWounds(session.getId())).hasSize(3);

        verify(generator, times(1)).tablesOf(List.of(project), asker);
        assertThat(copies).allSatisfy(t -> assertThat(t.getWeapons().getFirst().getStats().damage())
                .isEqualTo("1T8+T4"));
    }

    /**
     * Once the time is up, putting the wounds on every token again leaves each token's weapons as they are, rather
     * than putting on the reference as written; the derived values are still worked out once for each character.
     */
    @Test
    void refreshingTheWoundsAfterTheTimeIsUpKeepsTheTokensWeapons() {
        CharacterSheetRepository sheets = mock(CharacterSheetRepository.class);
        SheetCampaigns campaigns = mock(SheetCampaigns.class);
        CharacterSheets characterSheets = new CharacterSheets(sheets, mock(GameSessionRepository.class), tokens,
                mock(CampaignGears.class), campaigns, projection, mock(TokenCache.class), mock(PlayState.class),
                TestLimits.asBuilt());
        UUID characterId = UUID.randomUUID();
        List<Token> copies = List.of(token(characterId), token(characterId));
        copies.forEach(t -> t.getWeapons().add(new TokenWeapon("Sword",
                new WeaponStats("1T8+T4", "Svärd", null, null))));
        AtomicLong clock = new AtomicLong();
        SheetCampaign campaign = campaign(clock);
        clock.addAndGet(1_000);
        when(sheets.findBySessionId(session.getId())).thenReturn(List.of(sheet(characterId)));
        when(tokens.findBySessionId(session.getId())).thenReturn(copies);
        when(campaigns.load(session.getId())).thenReturn(campaign);

        assertThat(characterSheets.refreshWounds(session.getId())).isEmpty();

        assertThat(copies).allSatisfy(t -> assertThat(t.getWeapons()).extracting(w -> w.getStats().damage())
                .containsExactly("1T8+T4"));
        verify(generator, never()).tablesOf(List.of(project), asker);
    }

    /**
     * Matching every sheet again and putting the wounds on every token again (after the hit point settings changed)
     * read the campaign once, so its sheets share one time limit and their derived values are worked out once: the
     * tokens of a character with a sheet get theirs with the sheet's change, and only the others are gone over again.
     */
    @Test
    void refreshingSheetsAndWoundsReadsTheCampaignOnce() {
        CharacterSheetRepository sheets = mock(CharacterSheetRepository.class);
        SheetCampaigns campaigns = mock(SheetCampaigns.class);
        CharacterSheets characterSheets = new CharacterSheets(sheets, mock(GameSessionRepository.class), tokens,
                mock(CampaignGears.class), campaigns, projection, mock(TokenCache.class), mock(PlayState.class),
                TestLimits.asBuilt());
        UUID characterId = UUID.randomUUID();
        List<Token> copies = List.of(token(characterId), token(characterId));
        when(tokens.findByCharacterId(session.getId(), characterId)).thenReturn(copies);
        Token withoutSheet = token(UUID.randomUUID());
        withoutSheet.getWounds().add(new TokenWound(SheetProjection.TOTAL_HP, 3, 10));
        Token unhurt = token(UUID.randomUUID());
        when(sheets.findBySessionId(session.getId())).thenReturn(List.of(sheet(characterId)));
        when(tokens.findBySessionId(session.getId())).thenReturn(List.of(copies.get(0), withoutSheet, copies.get(1),
                unhurt));
        when(campaigns.load(session.getId())).thenReturn(campaign());

        CharacterSheets.Refreshed refreshed = characterSheets.refreshSheetsAndWounds(session.getId());

        verify(campaigns, times(1)).load(session.getId());
        verify(generator, times(1)).tablesOf(List.of(project), asker);
        assertThat(refreshed.sheets()).singleElement().satisfies(change -> assertThat(change.tokens()).hasSize(2));
        assertThat(refreshed.wounds()).hasSize(1);
        assertThat(withoutSheet.getWounds()).isEmpty();
        assertThat(copies).allSatisfy(t -> assertThat(t.getWeapons().getFirst().getStats().damage())
                .isEqualTo("1T8+T4"));
    }
}
