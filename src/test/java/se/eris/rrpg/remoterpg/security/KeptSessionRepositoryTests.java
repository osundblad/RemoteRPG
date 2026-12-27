package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpServletRequest;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.jdbc.core.JdbcOperations;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.MapSession;
import org.springframework.session.Session;
import org.springframework.session.web.http.HeaderHttpSessionIdResolver;
import org.springframework.session.web.http.SessionRepositoryFilter;
import org.springframework.transaction.support.TransactionOperations;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.ReentrantLock;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The sessions in front of the ones in the database, over a database made up here (what it holds, what it was asked,
 * and when it fails): which sessions are kept, that a kept one's requests ask nothing, that every change is in the
 * database as its request ends, and that a failure opens nothing.
 */
class KeptSessionRepositoryTests {

    private static final String LOGIN = SessionLogin.PREFIX + "11111111-1111-1111-1111-111111111111";
    private static final String OTHER_LOGIN = SessionLogin.PREFIX + "22222222-2222-2222-2222-222222222222";
    private static final Duration HALF_A_DAY = Duration.ofHours(12);

    /** The sessions as a database holds them: each read hands out a copy, and a save stores one. */
    private static class InDatabase implements FindByIndexNameSessionRepository<MapSession> {

        private final Map<String, MapSession> stored = new HashMap<>();
        private final List<String> asked = new ArrayList<>();
        private final NextSessionId ids;
        private @Nullable RuntimeException failure;
        private @Nullable RuntimeException failingDeletes;

        InDatabase(NextSessionId ids) {
            this.ids = ids;
        }

        private void ask(String what) {
            asked.add(what);
            if (failure != null) {
                throw failure;
            }
        }

        @Override
        public MapSession createSession() {
            return new MapSession(ids);
        }

        @Override
        public void save(MapSession session) {
            ask("save " + session.getId());
            if (!session.getId().equals(session.getOriginalId())) {
                stored.remove(session.getOriginalId());
            }
            MapSession copy = new MapSession(session);
            copy.setSessionIdGenerator(ids);
            stored.put(copy.getId(), copy);
        }

        @Override
        public @Nullable MapSession findById(String id) {
            ask("find " + id);
            MapSession found = stored.get(id);
            if (found == null) {
                return null;
            }
            MapSession copy = new MapSession(found);
            copy.setSessionIdGenerator(ids);
            return copy;
        }

        @Override
        public void deleteById(String id) {
            ask("delete " + id);
            if (failingDeletes != null) {
                throw failingDeletes;
            }
            stored.remove(id);
        }

        @Override
        public Map<String, MapSession> findByIndexNameAndIndexValue(String indexName, String indexValue) {
            ask("index " + indexValue);
            Map<String, MapSession> found = new HashMap<>();
            stored.forEach((id, session) -> {
                if (indexValue.equals(session.getAttribute("principal"))) {
                    found.put(id, new MapSession(session));
                }
            });
            return found;
        }
    }

    /** In whole milliseconds, as a session's times are stored. */
    private final AtomicReference<Instant> now = new AtomicReference<>(Instant.now().truncatedTo(ChronoUnit.MILLIS));
    private final Clock clock = new Clock() {
        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now.get();
        }
    };
    private final JdbcOperations jdbc = mock(JdbcOperations.class);
    private final NextSessionId ids = new NextSessionId();
    private final InDatabase database = new InDatabase(ids);
    private final KeptSessions kept = keeping(3);
    private final SignedInRequests requests = new SignedInRequests();
    private final KeptSessionRepository<MapSession> sessions = front(kept);

    private KeptSessions keeping(int most) {
        when(jdbc.batchUpdate(anyString(), anyList())).thenAnswer(call -> {
            List<Object[]> rows = call.getArgument(1);
            return rows.stream().mapToInt(_ -> 1).toArray();
        });
        return new KeptSessions(jdbc, TransactionOperations.withoutTransaction(), true, most, Duration.ofSeconds(30),
                clock);
    }

    private KeptSessionRepository<MapSession> front(KeptSessions keptIn) {
        return new KeptSessionRepository<>(database, keptIn, ids,
                value -> value.toString().getBytes(StandardCharsets.UTF_8),
                bytes -> new String(bytes, StandardCharsets.UTF_8), requests);
    }

    /** A session as stored after a campaign login; its id. Nothing of it is kept, and nothing counts as asked. */
    private String loggedIn() {
        String id = stored(LOGIN, "Ann");
        database.asked.clear();
        return id;
    }

    private String stored(String attribute, String value) {
        MapSession session = database.createSession();
        session.setAttribute(attribute, value);
        session.setMaxInactiveInterval(HALF_A_DAY);
        session.setLastAccessedTime(now.get());
        database.save(session);
        return session.getId();
    }

    /** A request of the session that changes nothing of it, from its read to its end. */
    private KeptSessionRepository.Copy request(String id) {
        KeptSessionRepository.Copy copy = sessions.findById(id);
        assertThat(copy).isNotNull();
        copy.setLastAccessedTime(now.get());
        sessions.save(copy);
        return copy;
    }

    @Nested
    class WhichAreKept {

        @Test
        void aSessionWithALoginIsReadOnce_andItsRequestsAskNothingAfterThat() {
            String id = loggedIn();

            KeptSessionRepository.Copy first = sessions.findById(id);
            database.asked.clear();
            now.set(now.get().plusSeconds(60));
            KeptSessionRepository.Copy second = request(id);

            assertThat(KeptSessionRepository.isKept(first)).isTrue();
            assertThat(KeptSessionRepository.isKept(second)).isTrue();
            assertThat(database.asked).isEmpty();
            assertThat(second.<String>getAttribute(LOGIN)).isEqualTo("Ann");
            assertThat(second.getAttributeNames()).containsExactly(LOGIN);
            assertThat(second.getId()).isEqualTo(id);
            assertThat(second.getMaxInactiveInterval()).isEqualTo(HALF_A_DAY);
            assertThat(second.getCreationTime()).isEqualTo(database.stored.get(id).getCreationTime());
            assertThat(second.isExpired()).isFalse();
            assertThat(sessions.findById(id).getLastAccessedTime()).as("used, as the next request sees it")
                    .isEqualTo(now.get());
        }

        @Test
        void aSessionWithASignInIsKeptToo() {
            String id = stored("SPRING_SECURITY_CONTEXT", "Ann, signed in");

            assertThat(KeptSessionRepository.isKept(sessions.findById(id))).isTrue();
        }

        /** Anybody can make one, by asking for a page: its requests are read and written as Spring Session does. */
        @Test
        void aSessionWithoutALoginOrSignInIsNeverKept() {
            String id = stored("nonce", "a sign-in being started");
            database.asked.clear();

            KeptSessionRepository.Copy copy = request(id);
            request(id);

            assertThat(KeptSessionRepository.isKept(copy)).isFalse();
            assertThat(kept.size()).isZero();
            assertThat(database.asked).containsExactly("find " + id, "save " + id, "find " + id, "save " + id);
        }

        @Test
        void aNewSessionIsNotKeptUntilARequestReadsItFromTheDatabase() {
            KeptSessionRepository.Copy made = sessions.createSession();
            made.setAttribute(LOGIN, "Ann");
            made.setMaxInactiveInterval(HALF_A_DAY);
            sessions.save(made);

            assertThat(KeptSessionRepository.isKept(made)).isFalse();
            assertThat(kept.size()).isZero();
            assertThat(KeptSessionRepository.isKept(sessions.findById(made.getId()))).isTrue();
        }

        @Test
        void pastTheMostKeptSessionsWorkAsBeforeAnyWere() {
            KeptSessionRepository<MapSession> one = front(keeping(1));
            String first = loggedIn();
            String second = loggedIn();

            assertThat(KeptSessionRepository.isKept(one.findById(first))).isTrue();
            KeptSessionRepository.Copy past = one.findById(second);
            past.setAttribute(OTHER_LOGIN, "Bo");
            one.save(past);

            assertThat(KeptSessionRepository.isKept(past)).isFalse();
            assertThat(database.stored.get(second).<String>getAttribute(OTHER_LOGIN)).isEqualTo("Bo");
        }

        @Test
        void aSessionThatHasRunOutIsLeftToTheDatabase_whichEndsIt() {
            String id = loggedIn();
            request(id);
            now.set(now.get().plus(HALF_A_DAY));
            database.stored.remove(id); // as Spring Session does with one it finds run out
            database.asked.clear();

            assertThat(sessions.findById(id)).isNull();
            assertThat(database.asked).containsExactly("find " + id);
            assertThat(kept.size()).isZero();
        }

        @Test
        void theSessionsOfASignInAreAlwaysAskedOfTheDatabase_andNoneIsKeptByIt() {
            String id = stored("principal", "ann");
            stored("principal", "bo");

            Map<String, KeptSessionRepository.Copy> found = sessions.findByIndexNameAndIndexValue(
                    FindByIndexNameSessionRepository.PRINCIPAL_NAME_INDEX_NAME, "ann");

            assertThat(found).containsOnlyKeys(id);
            assertThat(KeptSessionRepository.isKept(found.get(id))).isFalse();
            assertThat(kept.size()).isZero();
        }
    }

    @Nested
    class Changes {

        @Test
        void aChangedAttributeIsInTheDatabaseAsTheRequestEnds_andTheNextRequestReadsTheSessionAgain() {
            String id = loggedIn();
            KeptSessionRepository.Copy copy = sessions.findById(id);

            copy.setAttribute(OTHER_LOGIN, "Bo");
            assertThat(copy.<String>getAttribute(OTHER_LOGIN)).as("to the request itself").isEqualTo("Bo");
            assertThat(copy.getAttributeNames()).containsExactlyInAnyOrder(LOGIN, OTHER_LOGIN);
            sessions.save(copy);

            assertThat(database.stored.get(id).getAttributeNames()).containsExactlyInAnyOrder(LOGIN, OTHER_LOGIN);
            assertThat(kept.kept(id)).as("kept after the write").isNull();
            KeptSessionRepository.Copy next = sessions.findById(id);
            assertThat(KeptSessionRepository.isKept(next)).isTrue();
            assertThat(next.<String>getAttribute(OTHER_LOGIN)).isEqualTo("Bo");
        }

        @Test
        void aRemovedAttributeIsGoneFromTheDatabase() {
            String id = loggedIn();
            KeptSessionRepository.Copy copy = sessions.findById(id);

            copy.removeAttribute(LOGIN);
            assertThat(copy.<String>getAttribute(LOGIN)).isNull();
            assertThat(copy.getAttributeNames()).isEmpty();
            sessions.save(copy);

            assertThat(database.stored.get(id).getAttributeNames()).isEmpty();
            assertThat(KeptSessionRepository.isKept(sessions.findById(id))).as("without a login").isFalse();
        }

        @Test
        void whatIsSetToWhatItWas_orRemovedThoughNotThere_isNoChange() {
            String id = loggedIn();
            KeptSessionRepository.Copy copy = sessions.findById(id);
            database.asked.clear();

            copy.setAttribute(LOGIN, "Ann");
            copy.removeAttribute(OTHER_LOGIN);
            copy.setMaxInactiveInterval(HALF_A_DAY);
            sessions.save(copy);

            assertThat(database.asked).isEmpty();
            assertThat(kept.kept(id)).isNotNull();
        }

        @Test
        void howLongTheSessionIsKeptIsWrittenToo() {
            String id = loggedIn();
            KeptSessionRepository.Copy copy = sessions.findById(id);

            copy.setMaxInactiveInterval(Duration.ofHours(1));
            sessions.save(copy);

            assertThat(database.stored.get(id).getMaxInactiveInterval()).isEqualTo(Duration.ofHours(1));
            assertThat(sessions.findById(id).getMaxInactiveInterval()).isEqualTo(Duration.ofHours(1));
        }

        /** Each writes what it changed alone, to the session as the database has it then. */
        @Test
        void twoRequestsAtOnceBothHaveTheirChangesWritten() {
            String id = loggedIn();
            KeptSessionRepository.Copy one = sessions.findById(id);
            KeptSessionRepository.Copy other = sessions.findById(id);

            one.setAttribute(OTHER_LOGIN, "Bo");
            other.setAttribute("joined", "a third thing");
            sessions.save(one);
            sessions.save(other);

            assertThat(database.stored.get(id).getAttributeNames())
                    .containsExactlyInAnyOrder(LOGIN, OTHER_LOGIN, "joined");
        }

        /** A request saves its copy as its answer is sent, and again as it ends. */
        @Test
        void whatARequestSavedIsNotWrittenAgainOverWhatAnotherChangedSince() {
            String id = loggedIn();
            KeptSessionRepository.Copy one = sessions.findById(id);
            one.setAttribute(OTHER_LOGIN, "Bo");
            one.setMaxInactiveInterval(Duration.ofHours(1));
            sessions.save(one);
            KeptSessionRepository.Copy two = sessions.findById(id);
            two.removeAttribute(OTHER_LOGIN);
            two.setMaxInactiveInterval(HALF_A_DAY);
            sessions.save(two);
            database.asked.clear();

            sessions.save(one);

            assertThat(database.asked).isEmpty();
            assertThat(database.stored.get(id).getAttributeNames()).containsExactly(LOGIN);
            assertThat(database.stored.get(id).getMaxInactiveInterval()).isEqualTo(HALF_A_DAY);
            assertThat(one.<String>getAttribute(OTHER_LOGIN)).as("to the request itself").isEqualTo("Bo");
            assertThat(one.getMaxInactiveInterval()).isEqualTo(Duration.ofHours(1));
        }

        @Test
        void anAttributeAnotherRequestRemovedStaysRemoved_andOneThatWasNotThereIsAdded() {
            String id = loggedIn();
            KeptSessionRepository.Copy one = sessions.findById(id);
            KeptSessionRepository.Copy two = sessions.findById(id);
            two.removeAttribute(LOGIN);
            two.setAttribute("joined", "a third thing");
            sessions.save(two);

            one.setAttribute(LOGIN, "Ann, again");
            one.setAttribute(OTHER_LOGIN, "Bo");
            one.setAttribute("joined", "another third thing");
            sessions.save(one);

            assertThat(database.stored.get(id).getAttributeNames()).containsExactlyInAnyOrder(OTHER_LOGIN, "joined");
            assertThat(database.stored.get(id).<String>getAttribute("joined")).isEqualTo("another third thing");
            database.stored.get(id).removeAttribute(OTHER_LOGIN); // by a third request
            one.setAttribute(OTHER_LOGIN, "Bo, again");
            sessions.save(one);
            assertThat(database.stored.get(id).getAttributeNames()).as("the request had saved it")
                    .containsExactly("joined");
        }

        @Test
        void whatARequestChangesAfterItSavedIsWrittenByTheNextSave_alone() {
            String id = loggedIn();
            KeptSessionRepository.Copy copy = sessions.findById(id);
            copy.setAttribute(OTHER_LOGIN, "Bo");
            copy.setAttribute("joined", "a third thing");
            sessions.save(copy);
            database.stored.get(id).removeAttribute("joined"); // by another request

            copy.removeAttribute(OTHER_LOGIN);
            String given = copy.changeSessionId();
            sessions.save(copy);
            copy.setAttribute(LOGIN, "Ann, again");
            sessions.save(copy);
            database.asked.clear();
            sessions.save(copy);

            assertThat(database.asked).isEmpty();
            assertThat(copy.getId()).isEqualTo(given);
            assertThat(database.stored).containsOnlyKeys(given);
            assertThat(database.stored.get(given).getAttributeNames()).containsExactly(LOGIN);
            assertThat(database.stored.get(given).<String>getAttribute(LOGIN)).isEqualTo("Ann, again");
        }

        @Test
        void aChangeThatCouldNotBeWrittenIsWrittenByTheNextSave() {
            String id = loggedIn();
            KeptSessionRepository.Copy copy = sessions.findById(id);
            copy.setAttribute(OTHER_LOGIN, "Bo");
            database.failure = new IllegalStateException("The database is away");
            assertThatThrownBy(() -> sessions.save(copy)).hasMessage("The database is away");
            database.failure = null;

            sessions.save(copy);

            assertThat(database.stored.get(id).getAttributeNames()).containsExactlyInAnyOrder(LOGIN, OTHER_LOGIN);
        }

        /** It was let in before the session ran out, and is what keeps it. */
        @Test
        void aChangeByARequestDuringWhichTheSessionWouldHaveRunOutIsWritten() {
            String id = loggedIn();
            KeptSessionRepository.Copy copy = sessions.findById(id);
            now.set(now.get().plus(HALF_A_DAY).minusMillis(1));
            copy.setLastAccessedTime(now.get());
            copy.setAttribute(OTHER_LOGIN, "Bo");
            long used = now.get().toEpochMilli();
            now.set(now.get().plusSeconds(1));

            sessions.save(copy);

            verify(jdbc).batchUpdate(eq(KeptSessions.TOUCH), argThat((List<Object[]> rows) -> rows.size() == 1
                    && rows.getFirst()[0].equals(used) && rows.getFirst()[2].equals(id)));
            assertThat(database.stored.get(id).getAttributeNames()).containsExactlyInAnyOrder(LOGIN, OTHER_LOGIN);
        }

        /** The filter saves the session as the answer is sent, and once more when the request is over. */
        @Test
        void aRequestsChangesAreSavedOnceByTheFilter_thoughAnotherRequestChangesThemBeforeItIsOver() throws Exception {
            String id = loggedIn();
            sessions.findById(id);
            SessionRepositoryFilter<KeptSessionRepository.Copy> filter = new SessionRepositoryFilter<>(sessions);
            filter.setHttpSessionIdResolver(new HeaderHttpSessionIdResolver("session"));
            MockHttpServletRequest request = new MockHttpServletRequest();
            request.addHeader("session", id);

            filter.doFilter(request, new MockHttpServletResponse(), (asked, answer) -> {
                ((HttpServletRequest) asked).getSession(false).setAttribute(OTHER_LOGIN, "Bo");
                answer.flushBuffer();
                assertThat(database.stored.get(id).getAttributeNames()).as("saved as it is answered")
                        .containsExactlyInAnyOrder(LOGIN, OTHER_LOGIN);
                KeptSessionRepository.Copy another = sessions.findById(id);
                another.removeAttribute(OTHER_LOGIN);
                sessions.save(another);
                database.asked.clear();
            });

            assertThat(database.asked).as("read again, to see whether the browser has its id")
                    .containsExactly("find " + id);
            assertThat(database.stored.get(id).getAttributeNames()).containsExactly(LOGIN);
        }

        @Test
        void aRequestsOwnObjectsAreNotAnotherRequests() {
            KeptSessionRepository<MapSession> lists = new KeptSessionRepository<>(database, kept, ids,
                    value -> value.toString().getBytes(StandardCharsets.UTF_8),
                    bytes -> new ArrayList<>(List.of(new String(bytes, StandardCharsets.UTF_8))), requests);
            String id = loggedIn();

            List<String> one = lists.findById(id).getAttribute(LOGIN);
            KeptSessionRepository.Copy copy = lists.findById(id);
            List<String> other = copy.getAttribute(LOGIN);

            assertThat(one).isEqualTo(other).isNotSameAs(other);
            assertThat(copy.<List<String>>getAttribute(LOGIN)).as("the same request's").isSameAs(other);
        }
    }

    @Nested
    class Ended {

        @Test
        void anEndedSessionIsDeletedInTheDatabase_andNoLongerKept() {
            String id = loggedIn();
            request(id);

            sessions.deleteById(id);

            assertThat(database.stored).doesNotContainKey(id);
            assertThat(sessions.findById(id)).isNull();
        }

        @Test
        void whatASessionHeldAsItEndedIsTold_andNothingOfOneEndedBefore() {
            String id = loggedIn();
            KeptSessionRepository.Copy another = sessions.findById(id);
            another.setAttribute(OTHER_LOGIN, "Bo");
            another.removeAttribute(LOGIN);
            sessions.save(another);

            assertThat(sessions.end(id, Set.of(LOGIN, OTHER_LOGIN), true)).containsExactly(OTHER_LOGIN);

            assertThat(database.stored).doesNotContainKey(id);
            assertThat(sessions.findById(id)).isNull();
            assertThat(sessions.end(id, Set.of(LOGIN, OTHER_LOGIN), true)).isNull();
        }

        @Test
        void whatAMovedSessionHeldIsRememberedForAWhile_andNotOfOneThatEndedOtherwise() {
            String moved = loggedIn();
            String ended = loggedIn();
            sessions.end(moved, Set.of(LOGIN), true);
            sessions.deleteById(ended);
            sessions.end(ended, Set.of(LOGIN), true);
            String leftBehind = loggedIn();
            sessions.end(leftBehind, Set.of(OTHER_LOGIN), true);

            assertThat(sessions.movedWith(moved)).containsExactly(LOGIN);
            assertThat(sessions.movedWith(ended)).isEmpty();
            assertThat(sessions.movedWith(leftBehind)).as("a login that was not taken along").isEmpty();
            now.updateAndGet(at -> at.plus(KeptSessionRepository.MOVE_REMEMBERED));
            assertThat(sessions.movedWith(moved)).as("later").isEmpty();
        }

        /** Once the move is answered, what the browser took along is told of while its new session has it. */
        @Test
        void anAnsweredMoveIsToldOfWhileTheNewSessionHoldsWhatWasTaken_andForAMoment() {
            String before = loggedIn();
            sessions.end(before, Set.of(LOGIN), true);
            String after = loggedIn();
            sessions.movedTo(before, after);
            assertThat(sessions.movedWith(before)).as("under way").containsExactly(LOGIN);

            sessions.moveAnswered(before);
            assertThat(sessions.movedWith(before)).containsExactly(LOGIN);
            sessions.end(after, Set.of(LOGIN), true);
            assertThat(sessions.movedWith(before)).as("moved on").containsExactly(LOGIN);
            String last = loggedIn();
            sessions.movedTo(after, last);
            sessions.moveAnswered(after);
            assertThat(sessions.movedWith(before)).as("moved on, and answered").containsExactly(LOGIN);

            assertThat(sessions.removeNow(last, LOGIN)).isTrue();
            assertThat(sessions.movedWith(before)).as("logged out there").isEmpty();
        }

        @Test
        void aMoveAnsweredAWhileAgoRefusesNobody_whoNeverGotTheAnswer() {
            String before = loggedIn();
            sessions.end(before, Set.of(LOGIN), true);
            sessions.movedTo(before, loggedIn());
            sessions.moveAnswered(before);

            now.updateAndGet(at -> at.plus(KeptSessionRepository.MOVE_ANSWERED));

            assertThat(sessions.movedWith(before)).isEmpty();
            assertThat(sessions.movedBySignIn(before)).as("for a request held back since before").isTrue();
        }

        /** The sign-in failed as its session was saved, or before it had one: nobody was moved. */
        @ParameterizedTest
        @ValueSource(booleans = {true, false})
        void aMoveWhoseSessionWasNeverSavedIsNone(boolean made) {
            String before = loggedIn();
            sessions.end(before, Set.of(LOGIN), true);
            if (made) {
                sessions.movedTo(before, "never saved");
            }

            sessions.moveAnswered(before);

            assertThat(sessions.movedWith(before)).isEmpty();
            assertThat(sessions.movedBySignIn(before)).isFalse();
        }

        /**
         * The database refuses the new session once, and would take it as the answer to that failure is sent: whoever
         * left in between was told that nothing was left, so nothing is.
         */
        @Test
        void aNewSessionThatCouldNotBeSavedAsItsMoveWasAnsweredIsNeverSaved() {
            String before = loggedIn();
            sessions.end(before, Set.of(LOGIN), true);
            KeptSessionRepository.Copy late = sessions.createSession();
            late.setAttribute(LOGIN, "Ann");
            sessions.movedTo(before, late.getId());
            sessions.moveAnswered(before);
            assertThat(sessions.movedWith(before)).isEmpty();
            assertThat(sessions.beingMovedBySignIn(before)).isFalse();

            sessions.save(late);

            assertThat(database.stored).doesNotContainKey(late.getId());
            assertThat(sessions.findById(late.getId())).isNull();
            assertThat(sessions.movedWith(before)).isEmpty();
        }

        @Test
        void whetherTheDatabaseFailsOrNot_nobodyIsToldThatWhatWasTakenIsGone() {
            String before = loggedIn();
            sessions.end(before, Set.of(LOGIN), true);
            String after = loggedIn();
            sessions.movedTo(before, after);
            database.failure = new IllegalStateException("The database is away");

            sessions.moveAnswered(before);

            assertThat(sessions.movedWith(before)).containsExactly(LOGIN);
            assertThat(sessions.movedBySignIn(before)).isTrue();
        }

        @Test
        void aFirstLoginsMoveIsNoSignIns() {
            String before = stored("nonce", "1");
            sessions.end(before, Set.of("nonce"), false);

            assertThat(sessions.movedBySignIn(before)).isFalse();
            assertThat(sessions.movedWith(before)).containsExactly("nonce");
        }

        @Test
        void aSessionLacksALoginThatWasLoggedOut_andOneThatIsGoneLacksNothing() {
            String id = loggedIn();
            assertThat(sessions.lacks(id, LOGIN)).isFalse();
            sessions.removeNow(id, LOGIN);
            assertThat(sessions.lacks(id, LOGIN)).isTrue();
            sessions.deleteById(id);
            assertThat(sessions.lacks(id, LOGIN)).isFalse();
        }

        /** Somebody writes the session, or one of its stripe, and waits for the database: it has ended all the same. */
        @Test
        void aSessionEndsHereWithoutWaitingForWhoWritesIt_andNoMoveTakesAnythingAlongThen() throws Exception {
            String id = loggedIn();
            KeptSessionRepository.Copy underWay = sessions.findById(id);
            ReentrantLock lock = kept.lock(id);
            try (ExecutorService threads = Executors.newSingleThreadExecutor()) {
                lock.lock();
                try {
                    threads.submit(() -> sessions.endHere(List.of(id))).get(10, TimeUnit.SECONDS);
                } finally {
                    lock.unlock();
                }
            }

            assertThat(sessions.findById(id)).isNull();
            assertThat(sessions.end(id, Set.of(LOGIN), true)).as("taken along").isNull();
            assertThat(sessions.movedWith(id)).isEmpty();
            underWay.setAttribute(OTHER_LOGIN, "Bo");
            sessions.save(underWay);
            assertThat(database.stored.get(id).getAttributeNames()).as("not written to").containsExactly(LOGIN);

            sessions.deleteEnded();
            assertThat(database.stored).doesNotContainKey(id);
        }

        @Test
        void aSessionThatCouldNotBeEndedIsNotMoved() {
            String id = loggedIn();
            sessions.findById(id); // kept, so that only the end asks the database
            database.failure = new IllegalStateException("The database is away");

            assertThatThrownBy(() -> sessions.end(id, Set.of(LOGIN, OTHER_LOGIN), true)).isSameAs(database.failure);

            assertThat(sessions.movedWith(id)).isEmpty();
        }

        @Test
        void aMoveIsStillToldOf_afterAnotherOfTheSessionFailed() {
            String id = loggedIn();
            sessions.end(id, Set.of(LOGIN), true);
            database.failingDeletes = new IllegalStateException("The database is away");

            assertThatThrownBy(() -> sessions.end(id, Set.of(LOGIN), true)).isSameAs(database.failingDeletes);

            assertThat(sessions.movedWith(id)).containsExactly(LOGIN);
        }

        @Test
        void onlySoManyMovesAreRemembered_theLatest() {
            String oldest = loggedIn();
            sessions.end(oldest, Set.of(LOGIN), true);
            String next = loggedIn();
            sessions.end(next, Set.of(LOGIN), true);
            for (int more = 2; more <= KeptSessionRepository.MOST_MOVES; more++) {
                sessions.end(loggedIn(), Set.of(LOGIN), true);
            }

            assertThat(sessions.movedWith(oldest)).isEmpty();
            assertThat(sessions.movedWith(next)).containsExactly(LOGIN);
        }

        @Test
        void anAttributeRemovedNowIsGoneAtOnce_andOneMadeAnewStaysAsTheRequestEnds() {
            String id = loggedIn();
            KeptSessionRepository.Copy underWay = sessions.findById(id);

            assertThat(sessions.removeNow(id, LOGIN)).isTrue();
            assertThat(database.stored.get(id).getAttributeNames()).isEmpty();

            KeptSessionRepository.Copy another = sessions.findById(id);
            another.setAttribute(LOGIN, "Ann again");
            sessions.save(another);
            sessions.save(underWay);
            assertThat(database.stored.get(id).<String>getAttribute(LOGIN)).isEqualTo("Ann again");
            sessions.deleteById(id);
            assertThat(sessions.removeNow(id, LOGIN)).as("of a session that ended").isFalse();
        }

        @Test
        void endingASessionWaitsForWhoeverWritesIt() throws Exception {
            String id = loggedIn();
            sessions.findById(id);
            AtomicReference<Thread> waiting = new AtomicReference<>();
            ReentrantLock lock = kept.lock(id);
            try (ExecutorService threads = Executors.newSingleThreadExecutor()) {
                Future<Set<String>> held;
                lock.lock();
                try {
                    held = threads.submit(() -> {
                        waiting.set(Thread.currentThread());
                        return sessions.end(id, Set.of(LOGIN, OTHER_LOGIN), true);
                    });
                    await().until(() -> waiting.get() != null && lock.hasQueuedThread(waiting.get()));
                    sessions.deleteById(id);
                } finally {
                    lock.unlock();
                }
                assertThat(held.get(10, TimeUnit.SECONDS)).isNull();
            }
        }

        @Test
        void aRequestOfASessionEndedMeanwhileWritesNothingOfIt() {
            String id = loggedIn();
            KeptSessionRepository.Copy underWay = sessions.findById(id);
            sessions.deleteById(id);

            underWay.setAttribute(OTHER_LOGIN, "Bo");
            sessions.save(underWay);
            database.asked.clear();
            sessions.save(underWay);

            assertThat(database.asked).as("once is enough").isEmpty();
            assertThat(database.stored).isEmpty();
            assertThat(sessions.findById(id)).isNull();
        }
    }

    @Nested
    class NewIds {

        @Test
        void aKeptSessionGivenANewIdHasItInTheDatabase_andTheOldIdOpensNothing() {
            String old = loggedIn();
            KeptSessionRepository.Copy copy = sessions.findById(old);

            String told = copy.changeSessionId();
            assertThat(copy.getId()).as("what the browser is given").isEqualTo(told).isNotEqualTo(old);
            sessions.save(copy);

            assertThat(database.stored).containsOnlyKeys(told);
            assertThat(sessions.findById(old)).isNull();
            assertThat(sessions.findById(told).<String>getAttribute(LOGIN)).isEqualTo("Ann");
        }

        @Test
        void aSessionThatWasNotKeptGivenANewIdIsReadAgainUnderIt() {
            String old = stored("nonce", "a sign-in being started");
            KeptSessionRepository.Copy login = sessions.findById(old);
            login.setAttribute(LOGIN, "Ann");
            String given = login.changeSessionId();
            sessions.save(login);

            assertThat(database.stored).containsOnlyKeys(given);
            assertThat(sessions.findById(old)).isNull();
            KeptSessionRepository.Copy next = sessions.findById(given);
            assertThat(KeptSessionRepository.isKept(next)).isTrue();
            assertThat(next.getAttributeNames()).containsExactlyInAnyOrder("nonce", LOGIN);
        }

        @Test
        void aNewIdThatCouldNotBeWrittenLeavesTheOldOneInUse() {
            String old = loggedIn();
            KeptSessionRepository.Copy copy = sessions.findById(old);
            copy.changeSessionId();
            database.failure = new IllegalStateException("The database is away");
            assertThatThrownBy(() -> sessions.save(copy)).hasMessage("The database is away");
            database.failure = null;

            assertThat(database.stored).containsOnlyKeys(old);
            assertThat(sessions.findById(old).<String>getAttribute(LOGIN)).isEqualTo("Ann");
        }
    }

    @Nested
    class WhenTheDatabaseFails {

        private final RuntimeException away = new IllegalStateException("The database is away");

        @Test
        void aKeptSessionsRequestsGoOn() {
            String id = loggedIn();
            request(id);
            database.failure = away;

            KeptSessionRepository.Copy copy = request(id);

            assertThat(copy.<String>getAttribute(LOGIN)).isEqualTo("Ann");
        }

        /** "No session" would log the browser out, and have it ask for a new one. */
        @Test
        void aSessionThatIsNotKeptIsNotCalledMissing() {
            String id = loggedIn();
            database.failure = away;

            assertThatThrownBy(() -> sessions.findById(id)).isSameAs(away);
            assertThat(kept.size()).isZero();
        }

        @Test
        void aChangeThatCouldNotBeWrittenFails_andTheDatabaseDecidesWhatTheSessionHolds() {
            String id = loggedIn();
            KeptSessionRepository.Copy copy = sessions.findById(id);
            copy.setAttribute(OTHER_LOGIN, "Bo");
            database.failure = away;

            assertThatThrownBy(() -> sessions.save(copy)).isSameAs(away);

            assertThat(kept.kept(id)).as("kept after the failure").isNull();
            database.failure = null;
            assertThat(sessions.findById(id).getAttributeNames()).containsExactly(LOGIN);
        }

        @Test
        void anEndThatCouldNotBeWrittenFails_andTheDatabaseDecidesWhetherItIsThere() {
            String id = loggedIn();
            request(id);
            database.failure = away;

            assertThatThrownBy(() -> sessions.deleteById(id)).isSameAs(away);

            assertThat(kept.kept(id)).as("kept after the failure").isNull();
            assertThatThrownBy(() -> sessions.findById(id)).as("while it is away").isSameAs(away);
            database.failure = null;
            assertThat(sessions.findById(id)).as("still there: the end was not written").isNotNull();
        }

        /** The answer was lost, not the write: the database makes it a little later. */
        @ParameterizedTest
        @ValueSource(strings = {"end", "change", "change of one not kept"})
        void afterAWriteThatFailedTheSessionIsReadByEveryRequestForAWhile(String write) {
            String id = write.endsWith("not kept") ? stored("nonce", "a sign-in being started") : loggedIn();
            KeptSessionRepository.Copy copy = sessions.findById(id);
            copy.setAttribute(OTHER_LOGIN, "Bo");
            database.failure = away;
            assertThatThrownBy(() -> {
                if (write.equals("end")) {
                    sessions.deleteById(id);
                } else {
                    sessions.save(copy);
                }
            }).isSameAs(away);
            database.failure = null;
            database.stored.get(id).setAttribute(LOGIN, "Ann");

            assertThat(KeptSessionRepository.isKept(sessions.findById(id))).isFalse();
            now.set(now.get().plus(KeptSessions.UNSURE).minusMillis(1));
            assertThat(KeptSessionRepository.isKept(sessions.findById(id))).isFalse();
            MapSession ended = database.stored.remove(id);
            assertThat(sessions.findById(id)).as("ended after all").isNull();

            database.stored.put(id, ended);
            now.set(now.get().plusMillis(1));
            assertThat(KeptSessionRepository.isKept(sessions.findById(id))).isTrue();
        }
    }

    @Test
    void aSessionReadWhileAnotherRequestWritesItIsNotKeptAsItWasBefore() {
        String id = loggedIn();
        KeptSessions watched = keeping(3);
        InDatabase slow = new InDatabase(ids) {
            @Override
            public void save(MapSession session) {
                // Another request reads the session, as it still is, while this one writes it
                MapSession before = database.findById(session.getId());
                assertThat(before).isNotNull();
                long stamp = watched.stamp(session.getId());
                database.save(session);
                assertThat(watched.keep(session.getId(), stamp, () -> new KeptSessions.Entry(before.getId(),
                        before.getCreationTime(), before.getLastAccessedTime(), before.getMaxInactiveInterval(),
                        Map.of()))).as("kept as read before the write, by a reader that finished first").isNotNull();
            }

            @Override
            public @Nullable MapSession findById(String sessionId) {
                return database.findById(sessionId);
            }
        };
        KeptSessionRepository<MapSession> writing = new KeptSessionRepository<>(slow, watched, ids,
                value -> value.toString().getBytes(StandardCharsets.UTF_8),
                bytes -> new String(bytes, StandardCharsets.UTF_8), requests);
        KeptSessionRepository.Copy copy = writing.findById(id);
        copy.setAttribute(OTHER_LOGIN, "Bo");

        writing.save(copy);

        assertThat(watched.kept(id)).as("what was kept while the write was under way").isNull();
        assertThat(writing.findById(id).getAttributeNames()).containsExactlyInAnyOrder(LOGIN, OTHER_LOGIN);
    }

    @Test
    void theIdOfASessionReadAgainToBeWrittenIsTheOneItsRequestWasTold() {
        assertThat(ids.being("told", ids::generate)).isEqualTo("told");
        assertThat(ids.generate()).isNotEqualTo("told").hasSize(36);
        Session made = sessions.createSession();
        assertThat(made.getId()).hasSize(36);
        assertThat(made.changeSessionId()).isEqualTo(made.getId()).hasSize(36);
        assertThat(made.getCreationTime()).isNotNull();
        assertThat(made.getLastAccessedTime()).isNotNull();
        assertThat(made.isExpired()).isFalse();
        made.setAttribute("a", "value");
        assertThat(made.getAttributeNames()).containsExactly("a");
        made.removeAttribute("a");
        assertThat(made.<String>getAttribute("a")).isNull();
        made.setMaxInactiveInterval(HALF_A_DAY);
        assertThat(made.getMaxInactiveInterval()).isEqualTo(HALF_A_DAY);
    }
}
