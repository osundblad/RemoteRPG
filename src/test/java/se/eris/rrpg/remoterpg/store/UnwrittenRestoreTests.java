package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.dao.DataAccessResourceFailureException;
import se.eris.rrpg.remoterpg.store.DelayedWrites.PutBack;
import se.eris.rrpg.remoterpg.store.Unwritten.OfCampaign;

import java.io.IOException;
import java.nio.file.AccessDeniedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalStateException;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Which files are put back at the start, and what is left of them. */
@ExtendWith(OutputCaptureExtension.class)
class UnwrittenRestoreTests {

    private static final PutBack DONE = new PutBack(PutBack.Outcome.DONE, List.of());
    private static final PutBack OTHER_STATE = new PutBack(PutBack.Outcome.OTHER_STATE, List.of());

    @TempDir
    Path dir;

    private final RowWriter writer = mock(RowWriter.class);
    private final DelayedWrites delayed = mock(DelayedWrites.class);
    private final OfCampaign one = campaign();
    private final OfCampaign two = campaign();
    private UnwrittenRestore restore;

    @BeforeEach
    void setUp() {
        when(writer.schemaVersion()).thenReturn("134");
        restore = new UnwrittenRestore(new UnwrittenFiles(dir, Clock.systemUTC()), writer, delayed);
    }

    private static OfCampaign campaign() {
        return new OfCampaign(UUID.randomUUID(), UUID.randomUUID(), List.of(), UUID.randomUUID(), List.of(
                new Change(Kinds.WALL, UUID.randomUUID(), null, false),
                new Change(Kinds.NOTE, UUID.randomUUID(), null, false)), List.of());
    }

    private Path file(String schema, OfCampaign... campaigns) throws IOException {
        return file(5, schema, campaigns);
    }

    private Path file(long at, String schema, OfCampaign... campaigns) throws IOException {
        Path file = UnwrittenFiles.in(dir, Instant.ofEpochMilli(at));
        UnwrittenFiles.save(file, new Unwritten(schema, List.of(campaigns))::writeTo);
        return file;
    }

    private static List<OfCampaign> in(Path file) throws IOException {
        return UnwrittenText.fromJson(Files.readString(file)).campaigns();
    }

    @Test
    void aFileOfWhichAllIsPutBackIsDeleted_alsoWhenSomeOfItWasBefore() throws IOException {
        Path file = file("134", one, two);
        when(delayed.putBack(one)).thenReturn(DONE);
        when(delayed.putBack(two)).thenReturn(new PutBack(PutBack.Outcome.BEFORE, List.of()));

        restore.start();

        assertThat(file).doesNotExist();
        assertThat(restore.isRunning()).isTrue();
        restore.stop();
        assertThat(restore.isRunning()).isFalse();
    }

    @Test
    void whatTheDatabaseHasAnotherStateOfStaysInTheFile_andTheRestDoesNot(CapturedOutput log) throws IOException {
        Path file = file("134", one, two);
        when(delayed.putBack(one)).thenReturn(DONE);
        when(delayed.putBack(two)).thenReturn(OTHER_STATE);

        restore.start();

        assertThat(in(file)).containsExactly(two);
        assertThat(log).contains("2 changes of campaign " + one.campaign())
                .contains("The changes of campaign " + two.campaign());
    }

    @Test
    void whatTheDatabaseRefusesStaysInTheFile_andIsNeverPutBackByItself(CapturedOutput log) throws IOException {
        Path file = file("134", one);
        List<Change> refused = List.of(one.changes().getLast());
        when(delayed.putBack(one)).thenReturn(new PutBack(PutBack.Outcome.DONE, refused));

        restore.start();

        assertThat(log).contains("1 changes of campaign " + one.campaign());
        assertThat(in(file)).singleElement().satisfies(left -> {
            assertThat(left.changes()).isEqualTo(refused);
            assertThat(left.saved()).isNull();
            assertThat(left.maybe()).isEmpty();
            assertThat(left.next()).isNotEqualTo(one.next());
        });
    }

    @Test
    void aFileForOtherTablesOrFromAnotherVersionIsLeftAsItIs(CapturedOutput log) throws IOException {
        Path older = file("133", one);
        Path unknown = Files.writeString(dir.resolve("rrpg-unwritten-4.json"), "[]");
        String was = Files.readString(older);

        restore.start();

        verify(delayed, never()).putBack(any());
        assertThat(older).hasContent(was);
        assertThat(unknown).hasContent("[]");
        assertThat(log).contains("they are for version 133").contains("It is from another version of the app");
    }

    /** When the server is killed before the end, the next start only sees that the first was put back. */
    @Test
    void whatIsRefusedOfACampaignIsInTheFileBeforeTheNextIsTried() throws IOException {
        Path file = file("134", one, two);
        List<Change> refused = List.of(one.changes().getLast());
        when(delayed.putBack(one)).thenReturn(new PutBack(PutBack.Outcome.DONE, refused));
        when(delayed.putBack(two)).thenThrow(new DataAccessResourceFailureException("gone"));

        assertThatIllegalStateException().isThrownBy(restore::start);

        List<OfCampaign> left = in(file);
        assertThat(left).hasSize(2).last().isEqualTo(two);
        assertThat(left.getFirst().changes()).isEqualTo(refused);
        OfCampaign kept = left.getFirst();
        when(delayed.putBack(kept)).thenReturn(OTHER_STATE);
        doReturn(DONE).when(delayed).putBack(two);

        restore.start();

        assertThat(in(file)).containsExactly(kept);
    }

    @Test
    void oneThatFailsStaysInTheFile_andTheOthersArePutBack(CapturedOutput log) throws IOException {
        Path file = file("134", one, two);
        when(delayed.putBack(one)).thenThrow(new IllegalStateException("a fault of ours"));
        when(delayed.putBack(two)).thenReturn(DONE);

        restore.start();

        verify(delayed).putBack(two);
        assertThat(in(file)).containsExactly(one);
        assertThat(restore.isRunning()).isTrue();
        assertThat(log).contains("The changes of campaign " + one.campaign());
    }

    @Test
    void withoutRoomForWhatIsLeftTheOthersArePutBackAllTheSame(CapturedOutput log) throws IOException {
        Path file = file("134", one, two);
        when(delayed.putBack(one)).thenReturn(new PutBack(PutBack.Outcome.DONE, one.changes()));
        when(delayed.putBack(two)).thenReturn(DONE);
        UnwrittenFiles full = spy(new UnwrittenFiles(dir, Clock.systemUTC()));
        doThrow(new IOException("No space left on device")).when(full).replace(any(), any());

        new UnwrittenRestore(full, writer, delayed).start();

        verify(delayed).putBack(two);
        assertThat(in(file)).containsExactly(one, two);
        assertThat(log).contains("What is left of " + file + " could not be saved");
    }

    /** Without room the refused ones were not saved by themselves: the file is all that has them. */
    @Test
    void aFileThatStillHasWhatWasRefusedStaysAsItIs(CapturedOutput log) throws IOException {
        Path file = file("134", one, two);
        when(delayed.putBack(one)).thenReturn(new PutBack(PutBack.Outcome.BEFORE_BUT_THE_REFUSED, List.of()));
        when(delayed.putBack(two)).thenReturn(new PutBack(PutBack.Outcome.BEFORE, List.of()));

        restore.start();

        assertThat(in(file)).containsExactly(one);
        assertThat(log).contains("were put back before, but for some that the database refused");
    }

    private static OfCampaign olderOf(OfCampaign later) {
        return new OfCampaign(later.campaign(), later.saved(), List.of(), UUID.randomUUID(),
                List.of(later.changes().getFirst()), List.of());
    }

    /** Else the later, which has what the players saw last, could never be put back. */
    @Test
    void whatALaterFileKeepsOfACampaignIsNotPutBackFromAnOlder(CapturedOutput log) throws IOException {
        OfCampaign older = olderOf(one);
        Path first = file(5, "134", older, two);
        Path later = file(6, "134", one);
        when(delayed.putBack(one)).thenThrow(new IllegalStateException("a fault of ours"));
        when(delayed.putBack(two)).thenReturn(DONE);

        restore.start();

        verify(delayed, never()).putBack(older);
        assertThat(in(first)).containsExactly(older);
        assertThat(in(later)).containsExactly(one);
        assertThat(log).contains("The changes of campaign " + one.campaign() + " in " + first
                + " are not put back: a later file has newer ones");
    }

    @Test
    void neitherWhenTheLaterIsForOtherTables_butOtherCampaignsAre() throws IOException {
        OfCampaign older = olderOf(one);
        Path first = file(5, "134", older, two);
        file(6, "133", one);
        when(delayed.putBack(two)).thenReturn(DONE);

        restore.start();

        verify(delayed, never()).putBack(older);
        assertThat(in(first)).containsExactly(older);
    }

    /** Nobody can tell which campaigns it has. */
    @Test
    void nothingOlderIsPutBackWhileALaterFileCannotBeRead(CapturedOutput log) throws IOException {
        Path first = file(5, "134", one);
        Path later = Files.writeString(UnwrittenFiles.in(dir, Instant.ofEpochMilli(6)), "{");
        Path latest = file(7, "134", two);
        when(delayed.putBack(two)).thenReturn(DONE);

        restore.start();

        verify(delayed, never()).putBack(one);
        assertThat(in(first)).containsExactly(one);
        assertThat(later).exists();
        assertThat(latest).doesNotExist();
        assertThat(log).contains("The changes in " + first + " are not put back: a later file may have newer ones");
    }

    /** It has what was refused, say, which is never put back: the save the older goes on from decides alone. */
    @Test
    void whatALaterFileHasThatIsNotOfThisStateDoesNotKeepAnOlderFromBeingPutBack() throws IOException {
        OfCampaign older = olderOf(one);
        Path first = file(5, "134", older);
        Path later = file(6, "134", one);
        when(delayed.putBack(one)).thenReturn(OTHER_STATE);
        when(delayed.putBack(older)).thenReturn(DONE);

        restore.start();

        verify(delayed).putBack(older);
        assertThat(first).doesNotExist();
        assertThat(in(later)).containsExactly(one);
    }

    @Test
    void aLaterFileThatCannotBeDeletedDoesNotKeepAnOlderFromBeingPutBack(CapturedOutput log) throws IOException {
        Path first = file(5, "134", one);
        Path later = file(6, "134", two);
        when(delayed.putBack(any())).thenReturn(DONE);

        try (var _ = mockStatic(Files.class, call -> {
            if (call.getMethod().getName().equals("deleteIfExists") && later.equals(call.getArgument(0))) {
                throw new AccessDeniedException("no");
            }
            return call.callRealMethod();
        })) {
            restore.start();
        }

        verify(delayed).putBack(one);
        assertThat(first).doesNotExist();
        assertThat(later).exists();
        assertThat(log).contains(later + " could not be deleted, though all in it is put back");
    }

    @Test
    void norWhenALaterFileFailsAsAWhole() throws IOException {
        Path first = file(5, "134", one);
        file(6, "134", two);
        when(writer.schemaVersion()).thenThrow(new IllegalStateException("a fault of ours")).thenReturn("134");

        restore.start();

        verify(delayed, never()).putBack(any());
        assertThat(in(first)).containsExactly(one);
        assertThat(restore.isRunning()).isTrue();
    }

    /** As when a save was under way at the stop: the database has it, or has it not. */
    @Test
    void ofACampaignThatIsThereTwiceTheOneThatFitsIsPutBack_andTheOtherGoes(CapturedOutput log) throws IOException {
        OfCampaign without = olderOf(one);
        for (boolean committed : List.of(true, false)) {
            Path file = file("134", without, one);
            when(delayed.putBack(without)).thenReturn(committed ? OTHER_STATE : DONE);
            when(delayed.putBack(one)).thenReturn(committed ? DONE : OTHER_STATE);

            restore.start();

            assertThat(file).doesNotExist();
        }
        assertThat(log).doesNotContain("are not put back");
    }

    @Test
    void theOtherGoesTooWhenSomeIsRefused_alsoShouldTheServerBeStoppedThen() throws IOException {
        OfCampaign other = olderOf(one);
        Path file = file("134", one, other, two);
        List<Change> refused = List.of(one.changes().getLast());
        when(delayed.putBack(one)).thenReturn(new PutBack(PutBack.Outcome.DONE, refused));
        when(delayed.putBack(two)).thenThrow(new DataAccessResourceFailureException("gone"));

        assertThatIllegalStateException().isThrownBy(restore::start);

        verify(delayed, never()).putBack(other);
        assertThat(in(file)).hasSize(2).last().isEqualTo(two);
        assertThat(in(file).getFirst().changes()).isEqualTo(refused);
    }

    @Test
    void bothStayWhenNeitherFits_whichIsSaidOnce(CapturedOutput log) throws IOException {
        Path file = file("134", one, olderOf(one));
        List<OfCampaign> was = in(file);
        when(delayed.putBack(any())).thenReturn(OTHER_STATE);

        restore.start();

        assertThat(in(file)).isEqualTo(was);
        assertThat(log.getOut().split("are not put back", -1)).hasSize(2);
    }

    /** Played on from the older state, the campaign could never get its changes back. */
    @Test
    void theServerDoesNotStartWhenTheDatabaseGoesAwayMeanwhile() throws IOException {
        Path file = file("134", one);
        when(delayed.putBack(one)).thenThrow(new DataAccessResourceFailureException("gone"));

        assertThatIllegalStateException().isThrownBy(restore::start).withMessageContaining(file.toString());

        assertThat(in(file)).containsExactly(one);
        assertThat(restore.isRunning()).isFalse();
    }

    @Test
    void anyOtherFailureLeavesTheFileAndTheServerStarts(CapturedOutput log) throws IOException {
        Path file = file("134", one);
        when(delayed.putBack(one)).thenThrow(new IllegalStateException("a fault of ours"));

        restore.start();

        assertThat(in(file)).containsExactly(one);
        assertThat(restore.isRunning()).isTrue();
        assertThat(log).contains("could not be put back: they stay there");
    }

    @Test
    void itComesBeforeTheWriter() {
        when(delayed.getPhase()).thenReturn(100);

        assertThat(restore.getPhase()).isLessThan(100);
    }
}
