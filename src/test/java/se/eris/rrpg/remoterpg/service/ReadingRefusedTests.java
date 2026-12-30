package se.eris.rrpg.remoterpg.service;

import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentMatchers;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.GeneratorProject;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.CreatureRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorRollRequest;
import se.eris.rrpg.remoterpg.generator.engine.RollBudget;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorFormRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorProjectRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorTableRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import se.eris.rrpg.remoterpg.store.PlayState;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;
import java.util.stream.Stream;

import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.never;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static se.eris.rrpg.remoterpg.QuickWaits.await;

/** Whose share of the places for reading projects a roll takes, and what one that gets none is told. */
class ReadingRefusedTests {

    private final UUID owner = UUID.randomUUID();
    private final GameSession session = new GameSession("The River", "ABCDEF");
    private final ParticipantPrincipal guest = new ParticipantPrincipal(UUID.randomUUID(), session.getId(), Role.GM);
    private final GeneratorProjectRepository projects = mock(GeneratorProjectRepository.class);
    private final GeneratorTableRepository tables = mock(GeneratorTableRepository.class);
    private final PlayState state = mock(PlayState.class);
    private final CampaignOrder order = new CampaignOrder();
    /** How many places one may have for this. */
    private static final int EACH = 2;
    private final Processors places = new Processors(4, new SharedPlaces.Bounds(EACH, 4, EACH));
    private final GeneratorRolls rolls = new GeneratorRolls(projects, tables, mock(GeneratorFormRepository.class),
            JsonMapper.builder().build(), new TableProjectChanges(), state, order, TestLimits.asBuilt(), places);

    private UUID project() {
        GeneratorProject project = mock(GeneratorProject.class);
        UUID id = UUID.randomUUID();
        when(project.getId()).thenReturn(id);
        when(project.isPublicProject()).thenReturn(true);
        when(project.getUpdatedAt()).thenReturn(Instant.EPOCH);
        when(projects.findById(id)).thenReturn(Optional.of(project));
        return id;
    }

    /** A project that grows while the others are read is not read any more. */
    @Test
    void theSizeIsLookedAtBeforeEachProjectIsRead() {
        when(state.aside(ArgumentMatchers.<Supplier<Object>>any()))
                .thenAnswer(asked -> asked.<Supplier<?>>getArgument(0).get());
        TableProjectChanges changes = new TableProjectChanges();
        GeneratorRolls growing = new GeneratorRolls(projects, tables, mock(GeneratorFormRepository.class),
                JsonMapper.builder().build(), changes, state, order, TestLimits.asBuilt(), places);
        UUID first = project();
        UUID second = project();
        when(tables.findStoredByProjectId(first)).thenAnswer(_ -> {
            when(tables.sizeOnceRead(second)).thenReturn(Limit.CAMPAIGN_TABLE_BYTES.byDefault() + 1);
            changes.changed(second);
            return List.of();
        });

        assertThatThrownBy(() -> growing.tablesOf(List.of(first, second), "anna"))
                .isInstanceOf(TablesTooLargeException.class);
        verify(tables, never()).findStoredByProjectId(second);
    }

    /**
     * Its size was looked at, and it grew before it was read: told as a project of the campaign, which the sheets know
     * and keep a token's weapons as they are for, and as one project where it is rolled on by itself.
     */
    @Test
    void aProjectThatGrewBeforeItWasReadIsTooLarge_forTheCampaignAndByItself() {
        when(state.aside(ArgumentMatchers.<Supplier<Object>>any()))
                .thenAnswer(asked -> asked.<Supplier<?>>getArgument(0).get());
        UUID grown = project();
        when(tables.findStoredByProjectId(grown)).thenReturn(List.of(new GeneratorTableRepository.Stored("loot", "{}",
                null, Limit.CAMPAIGN_TABLE_BYTES.byDefault() * 2)));
        session.setRules(CampaignRules.DEFAULT.withTablesProjectIds(List.of(grown)));
        GameSessionRepository sessions = mock(GameSessionRepository.class);
        when(sessions.require(session.getId())).thenReturn(session);
        CampaignTables campaign = new CampaignTables(sessions, mock(GeneratorService.class), rolls);

        assertThatThrownBy(() -> rolls.tablesOf(List.of(grown), "anna")).isInstanceOf(TablesTooLargeException.class)
                .satisfies(e -> assertThat(TablesTooLargeException.isProblem(e.getMessage())).isTrue());
        assertThatThrownBy(() -> campaign.rollTable(guest, session.getId(), grown, "loot", new RollBudget.Output(),
                new HashMap<>())).hasMessage("The tables of the campaign's projects are 40 MB together and can be at"
                + " most 20 MB. Remove a project to roll this");
        assertThatThrownBy(() -> rolls.roll(guest, null, grown, new GeneratorRollRequest("loot", 1, null, null)))
                .hasMessageContaining("This project's tables are 40 MB and can be at most 20 MB to be rolled on");
    }

    private static List<GeneratorTableRepository.Stored> tablesOfSize(long size) {
        return List.of(new GeneratorTableRepository.Stored("loot",
                "{\"name\":\"loot\",\"entries\":[{\"result\":\"gold\"}]}",
                null, size));
    }

    /** What is in memory counts, though the first project has shrunk since it was read. */
    @Test
    void whatWasReadCountsAsItWasRead() {
        when(state.aside(ArgumentMatchers.<Supplier<Object>>any()))
                .thenAnswer(asked -> asked.<Supplier<?>>getArgument(0).get());
        TableProjectChanges changes = new TableProjectChanges();
        GeneratorRolls growing = new GeneratorRolls(projects, tables, mock(GeneratorFormRepository.class),
                JsonMapper.builder().build(), changes, state, order, TestLimits.asBuilt(), places);
        UUID shrinks = project();
        UUID grows = project();
        long most = Limit.CAMPAIGN_TABLE_BYTES.byDefault();
        when(tables.sizeOnceRead(shrinks)).thenReturn(most - 10);
        when(tables.findStoredByProjectId(shrinks)).thenAnswer(_ -> {
            when(tables.sizeOnceRead(shrinks)).thenReturn(1L);
            when(tables.sizeOnceRead(grows)).thenReturn(most - 10);
            changes.changed(shrinks);
            changes.changed(grows);
            return tablesOfSize(most - 10);
        });

        assertThatThrownBy(() -> growing.tablesOf(List.of(shrinks, grows), "anna"))
                .isInstanceOf(TablesTooLargeException.class);
        verify(tables, never()).findStoredByProjectId(grows);
    }

    /** Projects linked one after the other while a journey rolls: those linked no longer are let go of. */
    @Test
    void aJourneyHoldsNoMoreThanTheCampaignMay() {
        when(state.aside(ArgumentMatchers.<Supplier<Object>>any()))
                .thenAnswer(asked -> asked.<Supplier<?>>getArgument(0).get());
        GameSessionRepository sessions = mock(GameSessionRepository.class);
        when(sessions.require(session.getId())).thenReturn(session);
        CampaignTables campaign = new CampaignTables(sessions, mock(GeneratorService.class), rolls);
        long size = Limit.CAMPAIGN_TABLE_BYTES.byDefault() / 2 - 10;
        List<UUID> all = Stream.generate(this::project).limit(4).toList();
        all.forEach(id -> {
            when(tables.sizeOnceRead(id)).thenReturn(size);
            when(tables.findStoredByProjectId(id)).thenReturn(tablesOfSize(size));
        });
        Map<UUID, List<Table>> read = new HashMap<>();

        for (int i = 0; i < 3; i++) {
            session.setRules(CampaignRules.DEFAULT.withTablesProjectIds(all.subList(i, i + 2)));
            for (UUID id : all.subList(i, i + 2)) {
                assertThat(campaign.rollTable(guest, session.getId(), id, "loot", new RollBudget.Output(), read))
                        .isEqualTo("gold");
            }
            assertThat(read.keySet()).containsExactlyInAnyOrderElementsOf(all.subList(i, i + 2));
        }

        // Both still linked, and the one read has shrunk since: what is held is what was read
        session.setRules(CampaignRules.DEFAULT.withTablesProjectIds(List.of(all.getFirst(), all.get(1))));
        read.keySet().clear();
        read.put(all.getFirst(), new ReadTables(List.of(), Limit.CAMPAIGN_TABLE_BYTES.byDefault() - 10));
        assertThatThrownBy(() -> campaign.rollTable(guest, session.getId(), all.get(1), "loot",
                new RollBudget.Output(), read)).hasMessageContaining("Remove a project to roll this");
    }

    /** The second grows between the look at its size and the reading, and the first shrinks. */
    @Test
    void aJourneyDoesNotKeepAProjectThatGrewAsItWasRead() {
        when(state.aside(ArgumentMatchers.<Supplier<Object>>any()))
                .thenAnswer(asked -> asked.<Supplier<?>>getArgument(0).get());
        GameSessionRepository sessions = mock(GameSessionRepository.class);
        when(sessions.require(session.getId())).thenReturn(session);
        CampaignTables campaign = new CampaignTables(sessions, mock(GeneratorService.class), rolls);
        UUID first = project();
        UUID second = project();
        long size = Limit.CAMPAIGN_TABLE_BYTES.byDefault() - 10;
        when(tables.findStoredByProjectId(first)).thenReturn(tablesOfSize(size));
        when(tables.findStoredByProjectId(second)).thenReturn(tablesOfSize(size));
        session.setRules(CampaignRules.DEFAULT.withTablesProjectIds(List.of(first, second)));
        Map<UUID, List<Table>> read = new HashMap<>();
        campaign.rollTable(guest, session.getId(), first, "loot", new RollBudget.Output(), read);

        assertThatThrownBy(() -> campaign.rollTable(guest, session.getId(), second, "loot", new RollBudget.Output(),
                read)).hasMessageContaining("Remove a project to roll this");
        assertThat(read).containsOnlyKeys(first);
    }

    /** Ten projects being read by others are not waited for one after the other, each as long as one may be. */
    @Test
    void severalProjectsAreWaitedForNoLongerThanOne() {
        when(state.aside(ArgumentMatchers.<Supplier<Object>>any()))
                .thenAnswer(asked -> asked.<Supplier<?>>getArgument(0).get());
        UUID first = project();
        UUID second = project();
        AtomicInteger begun = new AtomicInteger();
        for (UUID id : List.of(first, second)) {
            when(tables.findStoredByProjectId(id)).thenAnswer(_ -> {
                begun.incrementAndGet();
                Thread.sleep(id.equals(first) ? 700 : 1500);
                return tablesOfSize(1);
            });
        }
        List<CompletableFuture<?>> others = new ArrayList<>();
        for (UUID id : List.of(first, second)) {
            others.add(CompletableFuture.supplyAsync(() -> rolls.tablesOf(List.of(id), "bo"),
                    Executors.newVirtualThreadPerTaskExecutor()));
        }
        await().until(() -> begun.get() == 2);

        order.lock(session.getId()); // they wait a second at most then
        try {
            // The first comes in time, and leaves less than the second needs
            assertThatThrownBy(() -> rolls.tablesOf(List.of(first, second), "anna"))
                    .hasMessage(DerivedValues.NOT_IN_TIME);
        } finally {
            order.unlock(session.getId());
        }
        others.forEach(CompletableFuture::join);
    }

    /** No other is read after it, before which its size would be looked at. */
    @Test
    void aLastProjectThatGrewIsRefusedAsItIsRead() {
        when(state.aside(ArgumentMatchers.<Supplier<Object>>any()))
                .thenAnswer(asked -> asked.<Supplier<?>>getArgument(0).get());
        TableProjectChanges changes = new TableProjectChanges();
        GeneratorRolls growing = new GeneratorRolls(projects, tables, mock(GeneratorFormRepository.class),
                JsonMapper.builder().build(), changes, state, order, TestLimits.asBuilt(), places);
        UUID last = project();
        when(tables.findStoredByProjectId(last)).thenAnswer(_ -> tablesOfSize(
                Limit.CAMPAIGN_TABLE_BYTES.byDefault() + 1));

        assertThatThrownBy(() -> growing.tablesOf(List.of(last), "anna")).isInstanceOf(TablesTooLargeException.class);
    }

    /** Neither is too large on its own, and the second was small when it was asked about. */
    @Test
    void projectsTooLargeTogetherAreRefusedThoughTheLastGrewAsItWasRead() {
        when(state.aside(ArgumentMatchers.<Supplier<Object>>any()))
                .thenAnswer(asked -> asked.<Supplier<?>>getArgument(0).get());
        UUID first = project();
        UUID last = project();
        long most = Limit.CAMPAIGN_TABLE_BYTES.byDefault() / 2 + 1;
        when(tables.findStoredByProjectId(first)).thenReturn(tablesOfSize(most));
        when(tables.findStoredByProjectId(last)).thenReturn(tablesOfSize(most));

        assertThat(rolls.tablesOf(List.of(first), "anna")).hasSize(1);
        assertThatThrownBy(() -> rolls.tablesOf(List.of(first, last), "anna"))
                .isInstanceOf(TablesTooLargeException.class);
    }

    /** A guest's roll and a creature's, while the campaign's owner has as many projects read as one may. */
    @Test
    void theCampaignsRollsCountForItsOwner_andAreToldToTryAgain() {
        session.setOwnerUserId(owner);
        when(state.aside(ArgumentMatchers.<Supplier<Object>>any()))
                .thenAnswer(asked -> asked.<Supplier<?>>getArgument(0).get());
        when(state.ownerIfInMemory(eq(session.getId()), any())).thenReturn(owner);
        CountDownLatch goOn = new CountDownLatch(1);
        AtomicInteger begun = new AtomicInteger();
        when(tables.findStoredByProjectId(any())).thenAnswer(_ -> {
            begun.incrementAndGet();
            goOn.await();
            return List.of();
        });
        // All of them before the first is read: a mock is not to be told its answers while other threads ask it
        List<UUID> larges = Stream.generate(this::project).limit(EACH).toList();
        UUID wanted = project();
        List<CompletableFuture<?>> all = new ArrayList<>();
        for (UUID large : larges) {
            all.add(CompletableFuture.supplyAsync(
                    () -> rolls.tablesOf(List.of(large), HeavyWork.keyOf(session.getId(), owner)),
                    Executors.newVirtualThreadPerTaskExecutor()));
        }
        await().until(() -> begun.get() == EACH);
        session.setRules(CampaignRules.DEFAULT.withTablesProjectIds(List.of(wanted)));
        GameSessionRepository sessions = mock(GameSessionRepository.class);
        when(sessions.require(session.getId())).thenReturn(session);
        CampaignTables campaign = new CampaignTables(sessions, mock(GeneratorService.class), rolls);

        order.lock(session.getId()); // so that they wait only briefly
        try {
            assertTooMany(() -> rolls.roll(guest, null, wanted, new GeneratorRollRequest("loot", 1, null, null)));
            assertTooMany(() -> campaign.rollForms(guest, session.getId(),
                    new CreatureRollRequest(List.of("An orc"), 1)));
            // What the party meets: not told as a table that is wrong
            assertTooMany(() -> campaign.rollTable(guest, session.getId(), wanted, "wolves", new RollBudget.Output(),
                    new HashMap<>()));
        } finally {
            order.unlock(session.getId());
            goOn.countDown();
        }
        all.forEach(CompletableFuture::join);
    }

    private static void assertTooMany(ThrowingCallable ask) {
        assertThatThrownBy(ask).isInstanceOfSatisfying(ResponseStatusException.class,
                e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
    }
}
