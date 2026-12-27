package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.dice.DiceNotation;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.repository.DiceRollLogRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** How much of the dice logs is in memory: by the size of their lines, and not their number alone. */
class DiceRollsSizeTests {

    private final DiceRollLogRepository kept = mock(DiceRollLogRepository.class);
    private final DiceRolls dice = new DiceRolls(mock(ParticipantRepository.class), mock(GameMapRepository.class),
            mock(TokenCache.class), kept, mock(Users.class), TestLimits.asBuilt(),
            mock(PartyNames.class));

    /** A roll of this many dice, written together. */
    private static DiceNotation.RolledRoll rolled(int dice) {
        DiceNotation.RolledTerm term = new DiceNotation.RolledTerm(1, dice, 6, Collections.nCopies(dice, 6), 6 * dice);
        return new DiceNotation.RolledRoll(List.of(new DiceNotation.RolledPart(null, List.of(term), 6 * dice)),
                6 * dice);
    }

    /** A line with this many dice. */
    private static RollDto line(int dice) {
        return new RollDto(UUID.randomUUID(), UUID.randomUUID(), "Someone", "d6", List.of(rolled(dice)), false,
                Instant.now(), List.of(), false, null);
    }

    /** A line as large as they come: a number for each of as many PCs as the limit lets have one, and a long note. */
    private static RollDto large() {
        return new RollDto(UUID.randomUUID(), UUID.randomUUID(), "Someone", "d6", List.of(), false, Instant.now(),
                Collections.nCopies(DiceRolls.MAX_IN_LINE, new RollDto.PcRoll(UUID.randomUUID(), "Somebody",
                        List.of(rolled(1)))), false, null);
    }

    private static DiceRollLogRepository.Latest whole(List<RollDto> rolls) {
        return new DiceRollLogRepository.Latest(rolls, true);
    }

    @BeforeEach
    void nothingIsKeptYet() {
        when(kept.latest(any(), anyInt(), anyLong())).thenReturn(whole(List.of()));
    }

    private List<UUID> inMemory(UUID sessionId) {
        return dice.visibleTo(new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.GM), sessionId, false)
                .stream().map(RollDto::id).toList();
    }

    private static List<UUID> ids(List<RollDto> lines) {
        return lines.stream().map(RollDto::id).toList();
    }

    @Test
    void ordinaryLinesAreLimitedByTheirNumber() {
        UUID sessionId = UUID.randomUUID();
        List<RollDto> lines = new ArrayList<>();
        for (int i = 0; i < DiceRolls.MAX_LOG + 5; i++) {
            lines.add(dice.log(sessionId, line(20)));
        }

        assertThat(inMemory(sessionId)).isEqualTo(ids(lines.subList(5, lines.size())));
    }

    @Test
    void theOldestOfLargeLinesGoFirst() {
        UUID sessionId = UUID.randomUUID();
        List<RollDto> lines = new ArrayList<>();
        for (int i = 0; i < 10; i++) {
            lines.add(dice.log(sessionId, large()));
        }
        int fit = (int) (DiceRolls.MAX_LOG_BYTES / RollSize.bytes(large()));

        assertThat(fit).isBetween(1, 5);
        assertThat(inMemory(sessionId)).isEqualTo(ids(lines.subList(10 - fit, 10)));
    }

    @Test
    void whatIsReadBackIsLimitedToo() {
        UUID sessionId = UUID.randomUUID();
        List<RollDto> lines = new ArrayList<>(Collections.nCopies(20, large()));
        RollDto before = line(500_000); // from before lines were limited
        lines.add(before);
        when(kept.latest(sessionId, DiceRolls.MAX_LOG, DiceRolls.MAX_LOG_BYTES)).thenReturn(whole(lines));

        List<RollDto> read = dice.visibleTo(new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.GM), sessionId,
                false);

        assertThat(read).hasSizeBetween(2, 6);
        assertThat(read.getLast().id()).isEqualTo(before.id());
        assertThat(RollSize.count(read.getLast().results())).isEqualTo(1);
    }

    @Test
    void theLogUsedLongestAgoIsForgotten_whenAllTakeTooMuch() {
        when(kept.latest(any(), anyInt(), anyLong())).thenAnswer(_ -> whole(List.of(large())));
        int fit = (int) (DiceRolls.MAX_ALL_BYTES / RollSize.bytes(large()));
        UUID first = UUID.randomUUID();
        UUID second = UUID.randomUUID();
        inMemory(first);
        inMemory(second);
        for (int i = 2; i < fit; i++) {
            inMemory(UUID.randomUUID());
        }
        inMemory(first);
        verify(kept, times(1)).latest(first, DiceRolls.MAX_LOG, DiceRolls.MAX_LOG_BYTES);

        inMemory(UUID.randomUUID()); // one more than there is room for: the second goes

        inMemory(first);
        verify(kept, times(1)).latest(first, DiceRolls.MAX_LOG, DiceRolls.MAX_LOG_BYTES);
        inMemory(second);
        verify(kept, times(2)).latest(second, DiceRolls.MAX_LOG, DiceRolls.MAX_LOG_BYTES);
    }

    /** Read back meanwhile, it could be without what waits. */
    @Test
    void aLogOfWhichSomethingWaitsIsForgottenAfterTheOthers_butStillWhenItMustBe() {
        when(kept.latest(any(), anyInt(), anyLong())).thenAnswer(_ -> whole(List.of(large())));
        int fit = (int) (DiceRolls.MAX_ALL_BYTES / RollSize.bytes(large()));
        UUID waits = UUID.randomUUID();
        UUID other = UUID.randomUUID();
        when(kept.waits(waits)).thenReturn(true);
        inMemory(waits); // used longest ago
        inMemory(other);
        for (int i = 2; i <= fit; i++) {
            inMemory(UUID.randomUUID());
        }
        inMemory(waits);
        verify(kept, times(1)).latest(waits, DiceRolls.MAX_LOG, DiceRolls.MAX_LOG_BYTES);
        inMemory(other);
        verify(kept, times(2)).latest(other, DiceRolls.MAX_LOG, DiceRolls.MAX_LOG_BYTES);

        when(kept.waits(any())).thenReturn(true); // of all of them
        for (int i = 0; i <= fit; i++) {
            inMemory(UUID.randomUUID());
        }
        inMemory(waits);
        verify(kept, times(2)).latest(waits, DiceRolls.MAX_LOG, DiceRolls.MAX_LOG_BYTES);
    }

    /** The database was busy, and rolls that waited to be written could not be sent before the log was read. */
    @Test
    void aLogReadBackWithoutWhatWaitedIsReadAgain() {
        UUID sessionId = UUID.randomUUID();
        RollDto first = line(1);
        RollDto waited = line(1);
        when(kept.latest(eq(sessionId), anyInt(), anyLong()))
                .thenReturn(new DiceRollLogRepository.Latest(List.of(first), false));

        assertThat(inMemory(sessionId)).containsExactly(first.id());
        RollDto roll = dice.log(sessionId, line(1));

        when(kept.latest(eq(sessionId), anyInt(), anyLong())).thenReturn(whole(List.of(first, waited, roll)));
        assertThat(inMemory(sessionId)).containsExactly(first.id(), waited.id(), roll.id());
        assertThat(inMemory(sessionId)).hasSize(3);
        verify(kept, times(3)).latest(sessionId, DiceRolls.MAX_LOG, DiceRolls.MAX_LOG_BYTES);
    }

    @Test
    void whoChangesALogThatIsNotWholeAtTheSameTimeChangesTheSame() {
        UUID sessionId = UUID.randomUUID();
        when(kept.latest(eq(sessionId), anyInt(), anyLong()))
                .thenReturn(new DiceRollLogRepository.Latest(List.of(), false));
        RollDto second = line(1);
        doAnswer(call -> {
            if (!call.getArgument(1, RollDto.class).id().equals(second.id())) {
                dice.log(sessionId, second); // done before the first is
                assertThat(inMemory(sessionId)).hasSize(2);
            }
            return null;
        }).when(kept).insert(eq(sessionId), any());

        dice.log(sessionId, line(1));

        verify(kept, times(1)).latest(sessionId, DiceRolls.MAX_LOG, DiceRolls.MAX_LOG_BYTES);
        assertThat(inMemory(sessionId)).as("read again").isEmpty();
    }

    /** The two have the same place in the map of the logs, which is locked while one is put there. */
    @Test
    void whileALogIsRead_othersRollAndAreForgotten() throws Exception {
        UUID slow = new UUID(0, 1);
        UUID other = new UUID(1, 0);
        assertThat(slow.hashCode()).isEqualTo(other.hashCode());
        when(kept.latest(any(), anyInt(), anyLong())).thenAnswer(_ -> whole(List.of(large())));
        int more = (int) (DiceRolls.MAX_ALL_BYTES / RollSize.bytes(large())) + 5;
        AtomicBoolean done = new AtomicBoolean();
        when(kept.latest(eq(slow), anyInt(), anyLong())).thenAnswer(_ -> {
            Thread others = Thread.ofPlatform().daemon().start(() -> {
                dice.log(other, line(1));
                IntStream.range(0, more).forEach(_ -> inMemory(UUID.randomUUID()));
                done.set(true);
            });
            others.join(5_000);
            return whole(List.of());
        });

        inMemory(slow);

        assertThat(done).isTrue();
        inMemory(other);
        verify(kept, times(2)).latest(other, DiceRolls.MAX_LOG, DiceRolls.MAX_LOG_BYTES);
    }

    @Test
    void aLogThatCouldNotBeReadIsReadTheNextTime() {
        UUID sessionId = UUID.randomUUID();
        RollDto first = line(1);
        when(kept.latest(eq(sessionId), anyInt(), anyLong())).thenThrow(new IllegalStateException("away"))
                .thenReturn(whole(List.of(first)));

        assertThatThrownBy(() -> dice.log(sessionId, line(1))).hasMessage("away");

        verify(kept, never()).insert(any(), any());
        assertThat(inMemory(sessionId)).containsExactly(first.id());
    }

    /** Else it could be read again without the roll, which would then be missing in memory. */
    @Test
    void aLogIsNotForgottenWhileARollOfItIsBeingKept() {
        when(kept.latest(any(), anyInt(), anyLong())).thenAnswer(_ -> whole(List.of(large())));
        int more = (int) (DiceRolls.MAX_ALL_BYTES / RollSize.bytes(large())) + 5;
        UUID sessionId = UUID.randomUUID();
        doAnswer(_ -> {
            for (int i = 0; i < more; i++) {
                inMemory(UUID.randomUUID());
            }
            return null;
        }).when(kept).insert(eq(sessionId), any());

        RollDto roll = dice.log(sessionId, line(1));

        assertThat(inMemory(sessionId)).contains(roll.id());
        verify(kept, times(1)).latest(sessionId, DiceRolls.MAX_LOG, DiceRolls.MAX_LOG_BYTES);
    }

    @Test
    void whatDoesNotFitInALineHasOnlyItsTotal() {
        List<RollDto.PcRoll> pcs = Collections.nCopies(600, new RollDto.PcRoll(UUID.randomUUID(), "Ada",
                List.of(rolled(100))));
        RollDto line = new RollDto(UUID.randomUUID(), UUID.randomUUID(), "Someone", "100d6", List.of(), true,
                Instant.now(), pcs, false, "A label");

        RollDto logged = dice.log(UUID.randomUUID(), line);

        assertThat(logged.pcs()).hasSize(600).allSatisfy(pc -> {
            assertThat(pc.name()).isEqualTo("Ada");
            assertThat(pc.results()).singleElement().satisfies(roll -> assertThat(roll.total()).isEqualTo(600));
        });
        assertThat(logged.pcs().get(19).results()).isEqualTo(pcs.getFirst().results());
        assertThat(RollSize.count(logged.pcs().get(20).results())).isEqualTo(1);
        assertThat(logged.hidden()).isTrue();
        assertThat(logged.label()).isEqualTo("A label");

        RollDto ordinary = line(DiceRolls.MAX_IN_LINE);
        assertThat(RollSize.shortened(ordinary, DiceRolls.MAX_IN_LINE)).isSameAs(ordinary);
        RollDto rolls = new RollDto(UUID.randomUUID(), UUID.randomUUID(), "Someone", "d6", List.of(), false,
                Instant.now(), List.of(new RollDto.PcRoll(UUID.randomUUID(), "Ada",
                Collections.nCopies(50, rolled(2)))), false, null);
        assertThat(RollSize.shortened(rolls, 10).pcs().getFirst().results()).hasSize(15);
    }

    /** The log read back meanwhile did not have the roll yet. */
    @Test
    void aRollIsInTheLogWhenTheLogWasForgottenWhileItWasBeingKept() {
        UUID sessionId = UUID.randomUUID();
        List<RollDto> stored = new ArrayList<>();
        when(kept.latest(eq(sessionId), anyInt(), anyLong())).thenAnswer(_ -> whole(List.copyOf(stored)));
        doAnswer(call -> {
            dice.forget(sessionId);
            assertThat(inMemory(sessionId)).isEmpty();
            stored.add(call.getArgument(1));
            return null;
        }).when(kept).insert(eq(sessionId), any());

        RollDto roll = dice.log(sessionId, line(1));

        assertThat(inMemory(sessionId)).containsExactly(roll.id());
    }

    @Test
    void aLongLabelIsCut() {
        RollDto line = line(1);
        RollDto labeled = line.stamped("Someone", "d6", line.results(), List.of(), "x".repeat(198) + "\uD83C\uDFB2 x",
                false);

        assertThat(RollSize.shortened(labeled, DiceRolls.MAX_IN_LINE).label()).isEqualTo("x".repeat(198) + "\u2026");
        assertThat(RollSize.cut("x".repeat(200), 200)).hasSize(200);
        assertThat(RollSize.cut(null, 200)).isNull();
    }

    @Test
    void whatIsRolledIsCountedByDiceAndNumbers() {
        assertThat(RollSize.count(DiceNotation.parse("2d6+1 d20").roll(sides -> sides).rolls())).isEqualTo(4);
        assertThat(RollSize.count(DiceNotation.parse("d20+5 >= 15").roll(sides -> sides).rolls())).isEqualTo(3);
        assertThat(RollSize.count(DiceNotation.parse("floor(7 / 2)").roll(sides -> sides).rolls())).isEqualTo(1);
        assertThat(RollSize.count(DiceNotation.parse("a:(1) b:(2) c:(3)").roll(sides -> sides).rolls())).isEqualTo(3);
        assertThat(RollSize.count(null)).isZero();
    }

    @Test
    void aLineIsAsLargeAsWhatIsInIt() {
        RollDto small = line(1);
        assertThat(RollSize.bytes(small)).isLessThan(1_500);
        assertThat(RollSize.bytes(line(1001)) - RollSize.bytes(small)).isEqualTo(20_000);

        RollDto forPcs = new RollDto(small.id(), small.participantId(), small.name(), small.notation(), List.of(),
                false, small.at(), Collections.nCopies(100, new RollDto.PcRoll(UUID.randomUUID(), "Ada",
                line(100).results())), false, "A label");
        assertThat(RollSize.bytes(forPcs)).isGreaterThan(100 * 2_000);
    }
}
