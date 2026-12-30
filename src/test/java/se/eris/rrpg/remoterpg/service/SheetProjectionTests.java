package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import se.eris.rrpg.remoterpg.TestTags;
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
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import se.eris.rrpg.remoterpg.store.PlayState;
import tools.jackson.databind.json.JsonMapper;

import java.lang.ref.WeakReference;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Consumer;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/** What a changed sheet puts on its tokens and shows, worked out from the campaign's derived values. */
@Tag(TestTags.SLOW)
class SheetProjectionTests {

    private final TokenRepository tokens = mock(TokenRepository.class);
    private final GeneratorRolls generator = mock(GeneratorRolls.class);
    private final TokenCache tokenCache = mock(TokenCache.class);
    private final TableProjectChanges changes = new TableProjectChanges();
    private final CampaignOrder order = mock(CampaignOrder.class);
    private final SheetProjection projection = new SheetProjection(tokens, generator, tokenCache, changes, order,
            new Processors());
    private final ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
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

    /** A sheet unlike any other, with a weapon whose damage reads the derived value Bonus. */
    private CharacterSheet sheet(UUID characterId) {
        CharacterSheet sheet = new CharacterSheet(characterId, session.getId());
        sheet.setData(sheet.getData().withFields(Map.of("who", characterId.toString())));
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

    /**
     * A sheet asked for again by another command is not worked out again, until it, a formula or a table changes: a
     * group that opens its campaign at once has its sheets worked out once.
     */
    @Test
    void aSheetIsWorkedOutOnceUntilSomethingOfItChanges() {
        CharacterSheet sheet = sheet(UUID.randomUUID());
        for (int i = 0; i < 3; i++) {
            assertThat(projection.derivedValues(campaign(), sheet)).extracting(CharacterSheetDto.Value::value)
                    .containsExactly("+T4");
        }
        verify(generator, times(1)).tablesOf(List.of(project), asker);

        when(generator.tablesOf(List.of(project), asker)).thenReturn(List.of(JsonMapper.builder().build()
                .readValue("{\"name\": \"bonus\", \"entries\": [{\"result\": \"+T6\"}]}", TableJson.class)
                .toModel()));
        changes.changed(project);
        assertThat(projection.derivedValues(campaign(), sheet)).extracting(CharacterSheetDto.Value::value)
                .containsExactly("+T6");

        sheet.setData(sheet.getData().withFields(Map.of("who", "somebody else")));
        projection.derivedValues(campaign(), sheet);
        verify(generator, times(3)).tablesOf(List.of(project), asker);

        session.setRules(session.getRules().withDerivedValues(
                List.of(new DerivedValue("Bonus", "weapons", "'2' + $[bonus]"))));
        assertThat(projection.derivedValues(campaign(), sheet)).extracting(CharacterSheetDto.Value::value)
                .containsExactly("2+T6");
    }

    /**
     * What was worked out before the campaign's turn is what the turn sends, also when a table changed in between: the
     * sheets are sent again for that change. A campaign that rolls on other tables by then has them worked out.
     */
    @Test
    void whatWasWorkedOutBeforeTheTurnIsNotWorkedOutInIt() {
        CharacterSheet sheet = sheet(UUID.randomUUID());
        SheetCampaign before = campaign();
        projection.derivedValues(before, sheet);
        changes.changed(project);

        assertThat(projection.derivedValues(campaign().after(before), sheet))
                .extracting(CharacterSheetDto.Value::value).containsExactly("+T4");
        verify(generator, times(1)).tablesOf(List.of(project), asker);

        AtomicLong clock = new AtomicLong();
        SheetCampaign late = campaign(clock);
        clock.addAndGet(1_000);
        CharacterSheet another = sheet(UUID.randomUUID());
        projection.derivedValues(late, another);
        assertThat(projection.derivedValues(campaign().after(late), another))
                .as("not in time then, so not now either").extracting(CharacterSheetDto.Value::value)
                .containsOnlyNulls();
        verify(generator, times(1)).tablesOf(List.of(project), asker);

        SheetCampaign now = campaign();
        assertThat(now.after(null)).isSameAs(now);
        assertThat(projection.outdated(now, before, project)).as("sent again for this change").isFalse();
        assertThat(projection.outdated(now, before, UUID.randomUUID())).as("another changed").isTrue();
        assertThat(projection.outdated(now, null, project)).isTrue();
        GameSession linkedElsewhere = new GameSession("Other", "code");
        SheetCampaign elsewhere = new SheetCampaign(linkedElsewhere, List.of(),
                new SheetCampaign.Tables(List.of(), Map.of()));
        assertThat(elsewhere.after(before)).isSameAs(elsewhere);
        assertThat(projection.outdated(elsewhere, before, project)).isTrue();
    }

    /** Who waits for a place has no tables of their own meanwhile, but goes on with them when others have them. */
    @Test
    void theTablesAreLetGoOfDuringAWait() {
        SheetCampaign campaign = campaign();
        List<Table> tables = new ArrayList<>();
        AtomicInteger read = new AtomicInteger();
        Supplier<List<Table>> derived = campaign.derivedTables(() -> {
            read.incrementAndGet();
            return tables;
        });
        derived.get();
        campaign.waiting(Duration.ofSeconds(1), (_, wait) -> {
            wait.begins();
            wait.ends();
            return null;
        });

        assertThat(derived.get()).as("still used by another").isSameAs(tables);
        assertThat(read).hasValue(1);
        campaign.rest();
        WeakReference<List<Table>> held = new WeakReference<>(new ArrayList<>());
        SheetCampaign alone = campaign();
        alone.derivedTables(held::get).get();
        alone.rest();
        await().until(() -> {
            System.gc();
            return held.get() == null;
        });
    }

    /** What went wrong this time (the tables could not be read, the time was up) is worked out again. */
    @Test
    void whatCouldNotBeWorkedOutIsTriedAgain() {
        CharacterSheet sheet = sheet(UUID.randomUUID());
        List<Table> tables = generator.tablesOf(List.of(project), asker);
        when(generator.tablesOf(List.of(project), asker)).thenThrow(new IllegalArgumentException("Unreadable"))
                .thenReturn(tables);
        assertThat(projection.derivedValues(campaign(), sheet)).extracting(CharacterSheetDto.Value::error)
                .containsExactly("Unreadable");

        AtomicLong clock = new AtomicLong();
        SheetCampaign late = campaign(clock);
        clock.addAndGet(1_000);
        assertThat(projection.derivedValues(late, sheet)).extracting(CharacterSheetDto.Value::error)
                .containsExactly(DerivedValues.NOT_IN_TIME);

        assertThat(projection.derivedValues(campaign(), sheet)).extracting(CharacterSheetDto.Value::value)
                .containsExactly("+T4");
    }

    /** Formulas that roll no table are worked out at once, whatever else is: they take no place and are not kept. */
    @Test
    void formulasWithoutTablesAreWorkedOutAtOnce() {
        session.setRules(session.getRules().withDerivedValues(
                List.of(new DerivedValue("Sum", "stats", "1 + 2"))));

        assertThat(projection.derivedValues(campaign(), sheet(UUID.randomUUID())))
                .extracting(CharacterSheetDto.Value::value).containsExactly("3");
        verify(generator, never()).tablesOf(any(), any());
    }

    /**
     * While others of the owner's sheets take every place they may have, who has the campaign's turn waits a second in
     * all, however many sheets it asks for, and shows the values as not worked out; a value that rolls no table is.
     */
    @Test
    void whoGetsNoPlaceInTimeShowsTheValuesAsNotWorkedOut() throws Exception {
        session.setRules(session.getRules().withDerivedValues(List.of(
                new DerivedValue("Bonus", "weapons", "$[bonus]"), new DerivedValue("Sum", "stats", "1 + 2"))));
        when(order.hasTurn()).thenReturn(true);
        CountDownLatch goOn = new CountDownLatch(1);
        CountDownLatch working = new CountDownLatch(Processors.EACH);
        List<Table> tables = generator.tablesOf(List.of(project), asker);
        when(generator.tablesOf(List.of(project), asker)).thenAnswer(_ -> {
            working.countDown();
            goOn.await();
            return tables;
        });
        try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
            try {
                for (int i = 0; i < Processors.EACH; i++) {
                    executor.submit(() -> projection.derivedValues(campaign(), sheet(UUID.randomUUID())));
                }
                assertThat(working.await(10, TimeUnit.SECONDS)).isTrue();
                SheetCampaign waiting = campaign();
                long from = System.nanoTime();
                for (int i = 0; i < 5; i++) {
                    List<CharacterSheetDto.Value> values =
                            projection.derivedValues(waiting, sheet(UUID.randomUUID()));
                    assertThat(values).extracting(CharacterSheetDto.Value::error)
                            .containsExactly(DerivedValues.NOT_IN_TIME, null);
                    assertThat(values.getLast().value()).isEqualTo("3");
                }
                assertThat(Duration.ofNanos(System.nanoTime() - from))
                        .isBetween(Duration.ofMillis(900), Duration.ofSeconds(4));
            } finally {
                goOn.countDown();
            }
        }
    }

    @Test
    void theTimeWaitedForAPlaceDoesNotCountAgainstTheTimeLimit() throws Exception {
        SheetCampaign campaign = campaign();
        assertThat(campaign.derivedBudget().timeUp()).isFalse();

        campaign.waiting(Duration.ofSeconds(5), (left, waited) -> {
            waited.begins();
            assertThat(left).isEqualTo(Duration.ofSeconds(5));
            sleep(DerivedValues.MAX_DURATION.plusMillis(100));
            waited.ends();
            return null;
        });

        assertThat(campaign.derivedBudget().timeUp()).isFalse();
        campaign.waiting(Duration.ofSeconds(5), (left, _) -> assertThat(left).isLessThan(Duration.ofSeconds(3)));
        campaign.waiting(Duration.ofSeconds(1), (left, _) -> assertThat(left).isZero());
    }

    /** A sheet that changed meanwhile is worked out in the turn: with the time that was left before the wait for it. */
    @Test
    void theWaitForTheTurnDoesNotCountAgainstTheTimeLimit() {
        SheetCampaign before = campaign();
        assertThat(before.derivedBudget().timeUp()).isFalse();
        before.rest();
        sleep(DerivedValues.MAX_DURATION.plusMillis(100));

        SheetCampaign now = campaign().after(before);

        assertThat(now.derivedBudget()).isSameAs(before.derivedBudget());
        assertThat(now.derivedBudget().timeUp()).isFalse();
        now.waiting(Duration.ofSeconds(1), (left, _) -> assertThat(left).as("for places").isEqualTo(
                Duration.ofSeconds(1)));
    }

    @Test
    void sheetsThatTookLongAreNotWorkedOutAgain() {
        assertThat(CharacterSheets.isLastTry(1, Duration.ofMillis(500))).isFalse();
        assertThat(CharacterSheets.isLastTry(1, CharacterSheets.LONGEST_TRYING)).isTrue();
        assertThat(CharacterSheets.isLastTry(CharacterSheets.MOST_TRIES, Duration.ZERO)).isTrue();
    }

    /** A new token has no weapons to keep: it gets them as written, and the sheets are worked out once more. */
    @Test
    void aNewTokenWhoseWeaponsAreNotWorkedOutGetsThemLater() {
        CharacterSheetRepository sheets = mock(CharacterSheetRepository.class);
        SheetCampaigns campaigns = mock(SheetCampaigns.class);
        CharacterSheets characterSheets = new CharacterSheets(sheets, mock(GameSessionRepository.class), tokens,
                mock(CampaignGears.class), campaigns, projection, mock(TokenCache.class), mock(PlayState.class),
                TestLimits.asBuilt(), mock(PartyNames.class), events);
        UUID characterId = UUID.randomUUID();
        when(sheets.findById(characterId)).thenReturn(Optional.of(sheet(characterId)));
        when(campaigns.load(session.getId())).thenAnswer(_ -> campaign());
        List<Table> tables = generator.tablesOf(List.of(project), asker);
        when(generator.tablesOf(List.of(project), asker))
                .thenThrow(new IllegalArgumentException(DerivedValues.NOT_IN_TIME)).thenReturn(tables);

        assertThat(characterSheets.weapons(characterId)).singleElement()
                .satisfies(weapon -> assertThat(weapon.getStats().damage()).isEqualTo("1T8{Bonus}"));
        verify(events).publishEvent(new WeaponsNotWorkedOut(session.getId()));

        assertThat(characterSheets.weapons(characterId)).singleElement()
                .satisfies(weapon -> assertThat(weapon.getStats().damage()).isEqualTo("1T8+T4"));
        verifyNoMoreInteractions(events);
    }

    /**
     * When another of the campaign's projects changes while the sheets are worked out, they are worked out again before
     * the turn is taken once more, never in it; when that goes on, what there is is sent.
     */
    @Test
    void sheetsAreNotWorkedOutInTheTurn_whenAnotherProjectChangesMeanwhile() {
        UUID other = UUID.randomUUID();
        session.setRules(session.getRules().withTablesProjectIds(List.of(project, other)));
        CharacterSheetRepository sheets = mock(CharacterSheetRepository.class);
        GameSessionRepository sessions = mock(GameSessionRepository.class);
        SheetCampaigns campaigns = mock(SheetCampaigns.class);
        PlayState state = mock(PlayState.class);
        CharacterSheets characterSheets = new CharacterSheets(sheets, sessions, tokens, mock(CampaignGears.class),
                campaigns, projection, mock(TokenCache.class), state, TestLimits.asBuilt(),
                mock(PartyNames.class), events);
        UUID characterId = token(UUID.randomUUID()).getCharacterId();
        when(sessions.findByRulesContaining(project.toString())).thenReturn(List.of(session));
        when(sessions.findById(session.getId())).thenReturn(Optional.of(session));
        when(sheets.findBySessionId(session.getId())).thenReturn(List.of(sheet(characterId)));
        when(campaigns.load(session.getId())).thenAnswer(_ -> campaign());
        List<Table> tables = generator.tablesOf(List.of(project), asker);
        List<String> done = new ArrayList<>();
        AtomicInteger changesToCome = new AtomicInteger(1);
        when(generator.tablesOf(List.of(project, other), asker)).thenAnswer(_ -> {
            done.add("read");
            if (changesToCome.getAndDecrement() > 0) {
                changes.changed(other);
            }
            return tables;
        });
        doAnswer(call -> {
            call.<Runnable>getArgument(1).run();
            return null;
        }).when(state).beforeCampaignTurn(any(), any());
        doAnswer(call -> {
            done.add("turn");
            call.<Consumer<Object>>getArgument(2).accept(call.<Supplier<?>>getArgument(1).get());
            return null;
        }).when(state).inCampaignTurn(any(), any(), any());

        assertThat(characterSheets.refreshForTables(project, _ -> done.add("published"),
                _ -> done.add("outdated"))).hasSize(1);
        assertThat(done).containsExactly("read", "turn", "read", "turn", "published");

        done.clear();
        changes.changed(project);
        changesToCome.set(100);
        assertThat(characterSheets.refreshForTables(project, _ -> done.add("published"),
                _ -> done.add("outdated"))).hasSize(1);
        assertThat(done).containsExactly("read", "turn", "read", "turn", "read", "turn", "published", "outdated");
    }

    /**
     * The wait for a campaign's turn may be long, and holds no tables in memory; a campaign deleted meanwhile is passed
     * over, and the next one is gone through.
     */
    @Test
    void noTablesAreHeldInTheWaitForTheTurn_andACampaignThatIsGoneIsPassedOver() {
        CharacterSheetRepository sheets = mock(CharacterSheetRepository.class);
        GameSessionRepository sessions = mock(GameSessionRepository.class);
        SheetCampaigns campaigns = mock(SheetCampaigns.class);
        PlayState state = mock(PlayState.class);
        CharacterSheets characterSheets = new CharacterSheets(sheets, sessions, tokens, mock(CampaignGears.class),
                campaigns, projection, mock(TokenCache.class), state, TestLimits.asBuilt(),
                mock(PartyNames.class), events);
        GameSession gone = new GameSession("Gone", "code");
        gone.setRules(session.getRules());
        UUID characterId = token(UUID.randomUUID()).getCharacterId();
        when(sessions.findByRulesContaining(project.toString())).thenReturn(List.of(gone, session));
        when(sessions.findById(gone.getId())).thenReturn(Optional.empty());
        when(sessions.findById(session.getId())).thenReturn(Optional.of(session));
        when(campaigns.load(gone.getId())).thenThrow(new IllegalStateException("No such campaign"));
        when(sheets.findBySessionId(session.getId())).thenReturn(List.of(sheet(characterId)));
        when(campaigns.load(session.getId())).thenAnswer(_ -> campaign());
        List<Table> tables = generator.tablesOf(List.of(project), asker);
        List<WeakReference<List<Table>>> read = new ArrayList<>();
        when(generator.tablesOf(List.of(project), asker)).thenAnswer(_ -> {
            List<Table> copy = new ArrayList<>(tables);
            read.add(new WeakReference<>(copy));
            return copy;
        });
        doAnswer(call -> {
            call.<Runnable>getArgument(1).run();
            return null;
        }).when(state).beforeCampaignTurn(any(), any());
        doAnswer(call -> {
            await().until(() -> {
                System.gc();
                return read.stream().allMatch(list -> list.refersTo(null));
            });
            call.<Consumer<Object>>getArgument(2).accept(call.<Supplier<?>>getArgument(1).get());
            return null;
        }).when(state).inCampaignTurn(any(), any(), any());

        assertThat(characterSheets.refreshForTables(project, _ -> {
        }, _ -> {
        })).hasSize(1);
        assertThat(read).hasSize(1);
    }

    /** After a project changed, its tables are read and rolled on before the campaign's turn is taken, not in it. */
    @Test
    void theSheetsAreWorkedOutBeforeTheTurnIsTaken() {
        CharacterSheetRepository sheets = mock(CharacterSheetRepository.class);
        GameSessionRepository sessions = mock(GameSessionRepository.class);
        SheetCampaigns campaigns = mock(SheetCampaigns.class);
        PlayState state = mock(PlayState.class);
        CharacterSheets characterSheets = new CharacterSheets(sheets, sessions, tokens, mock(CampaignGears.class),
                campaigns, projection, mock(TokenCache.class), state, TestLimits.asBuilt(),
                mock(PartyNames.class), events);
        UUID characterId = token(UUID.randomUUID()).getCharacterId();
        when(sessions.findByRulesContaining(project.toString())).thenReturn(List.of(session));
        when(sessions.findById(session.getId())).thenReturn(Optional.of(session));
        when(sheets.findBySessionId(session.getId())).thenReturn(List.of(sheet(characterId)));
        when(campaigns.load(session.getId())).thenAnswer(_ -> campaign());
        List<String> done = new ArrayList<>();
        List<Table> tables = generator.tablesOf(List.of(project), asker);
        when(generator.tablesOf(List.of(project), asker)).thenAnswer(_ -> {
            done.add("read");
            return tables;
        });
        doAnswer(call -> {
            call.<Runnable>getArgument(1).run();
            return null;
        }).when(state).beforeCampaignTurn(any(), any());
        doAnswer(call -> {
            done.add("turn");
            call.<Consumer<Object>>getArgument(2).accept(call.<Supplier<?>>getArgument(1).get());
            return null;
        }).when(state).inCampaignTurn(any(), any(), any());

        assertThat(characterSheets.refreshForTables(project, _ -> done.add("published"),
                _ -> done.add("outdated"))).singleElement()
                .satisfies(change -> assertThat(change.sheet().sheet().values())
                        .extracting(CharacterSheetDto.Value::value).containsExactly("+T4"));

        assertThat(done).containsExactly("read", "turn", "published");
    }

    private static void sleep(Duration time) {
        try {
            Thread.sleep(time);
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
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
                TestLimits.asBuilt(), mock(PartyNames.class), events);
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
                TestLimits.asBuilt(), mock(PartyNames.class), events);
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
                TestLimits.asBuilt(), mock(PartyNames.class), events);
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
