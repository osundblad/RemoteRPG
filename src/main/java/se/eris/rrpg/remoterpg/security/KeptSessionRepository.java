package se.eris.rrpg.remoterpg.security;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.Session;
import se.eris.rrpg.remoterpg.store.DatabaseAway;

import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * The HTTP sessions, in front of the ones in the database (Spring Session JDBC, {@code sessions}): a session with a
 * campaign login or a sign-in is read from the database once and kept ({@link KeptSessions}), and a request of it
 * that changes nothing of it reads and writes nothing there. Spring Session by itself reads the session and writes
 * when it was last used on every request.
 *
 * <p>What a session holds is in the database before it counts:
 * <ul>
 *     <li>A request that changed an attribute, how long the session is kept or its id has that written as it ends:
 *     the session is read from the database again, the request's changes alone are made to it, and it is saved, as
 *     Spring Session saves the changes of a request's own copy. A request saves its copy more than once (as its
 *     answer is sent, and as it ends): each change is written the first time only. The session is no longer kept
 *     from before that until the next request reads it again, however the write went; and for a minute after a
 *     write that failed every request reads it there, as the database may have made it all the same.</li>
 *     <li>A session without a login or sign-in (anybody can make one) is never kept: its requests read and write it
 *     as before ({@link PassedOn}).</li>
 *     <li>Ending a session deletes it in the database; it is no longer kept from before that. One a browser signs out
 *     of, or that a user's block or deletion ends, has ended before that already, also when the database fails: its row
 *     is deleted once it can be ({@link #endForGood}). (Only a restart before that would find it there again.)</li>
 *     <li>The sessions of a sign-in are always asked of the database.</li>
 *     <li>A database that cannot be reached is a failure, never "no session": that would log the browser out.</li>
 * </ul>
 *
 * @param <S> the sessions as the database's repository has them
 */
public final class KeptSessionRepository<S extends Session>
        implements FindByIndexNameSessionRepository<KeptSessionRepository.Copy> {

    /** A request's own copy of a session. */
    public sealed interface Copy extends Session {
    }

    /** How long what a session held when it was moved is remembered: far longer than a request takes. */
    static final Duration MOVE_REMEMBERED = Duration.ofMinutes(2);
    /**
     * How long after a move was answered the browser may still ask with the session before, its request having left
     * before the answer came. One that does so later never got the answer, and has nothing of the new session.
     */
    static final Duration MOVE_ANSWERED = Duration.ofSeconds(30);
    /** The most moves remembered; the oldest go first. */
    static final int MOST_MOVES = 10_000;

    /**
     * A browser moved from one session to another: the names of what it took along, whether by a sign-in, when, the
     * session it was moved to (null until that is made), and when the request that moved it had ended (null until then).
     */
    private record Moved(Set<String> taken, boolean signIn, Instant at, @Nullable String to,
                         @Nullable Instant answered) {
    }

    private final FindByIndexNameSessionRepository<S> sessions;
    private final KeptSessions kept;
    /**
     * The sessions ended lately by moving their browser to another ({@link #end}), by their ids, the oldest first; read
     * and changed under its own monitor.
     */
    private final Map<String, Moved> moved = new LinkedHashMap<>();
    /**
     * The sessions ended for good whose rows are in the database still, as it failed, or is yet to be asked: they are
     * no sessions any more for anybody here. {@link #deleteEnded} deletes them there.
     */
    private final Set<String> ended = ConcurrentHashMap.newKeySet();
    private final SignedInRequests requests;
    private final NextSessionId ids;
    private final Function<Object, byte[]> write;
    private final Function<byte[], @Nullable Object> read;

    /**
     * @param sessions the sessions in the database, which makes its ids with {@code ids}
     * @param write    an attribute as it is stored
     * @param read     an attribute from what is stored; null for what cannot be read
     * @param requests the requests under way, which are told of a browser that is moved
     */
    public KeptSessionRepository(FindByIndexNameSessionRepository<S> sessions, KeptSessions kept, NextSessionId ids,
                                 Function<Object, byte[]> write, Function<byte[], @Nullable Object> read,
                                 SignedInRequests requests) {
        this.requests = requests;
        this.sessions = sessions;
        this.kept = kept;
        this.ids = ids;
        this.write = write;
        this.read = read;
    }

    @Override
    public @NonNull Copy createSession() {
        return new PassedOn<>(sessions.createSession(), null);
    }

    @Override
    public @Nullable Copy findById(@NonNull String id) {
        if (ended.contains(id)) {
            return null;
        }
        KeptSessions.Entry entry = kept.kept(id);
        if (entry != null) {
            return new Kept(entry, kept, ids, read);
        }
        long stamp = kept.stamp(id);
        S session = sessions.findById(id);
        if (session == null) {
            return null;
        }
        if (SessionLogin.holdsLoginOrSignIn(session.getAttributeNames())) {
            entry = kept.keep(id, stamp, () -> entryOf(session));
            if (entry != null) {
                return new Kept(entry, kept, ids, read);
            }
        }
        return new PassedOn<>(session, id);
    }

    private KeptSessions.Entry entryOf(S session) {
        Map<String, byte[]> attributes = new HashMap<>();
        for (String name : session.getAttributeNames()) {
            Object value = session.getAttribute(name);
            if (value != null) {
                attributes.put(name, write.apply(value));
            }
        }
        return new KeptSessions.Entry(session.getId(), session.getCreationTime(), session.getLastAccessedTime(),
                session.getMaxInactiveInterval(), attributes);
    }

    @Override
    public void save(@NonNull Copy copy) {
        switch (copy) {
            case PassedOn<?> passedOn -> savePassedOn(passedOn);
            case Kept ours -> saveKept(ours);
        }
    }

    /** Saves a session that was not kept when its request read it, as Spring Session does. */
    private void savePassedOn(PassedOn<?> copy) {
        @SuppressWarnings("unchecked") // only this repository makes them, of its own sessions
        S session = (S) copy.session;
        String id = session.getId();
        String first = copy.readId != null ? copy.readId : id;
        ReentrantLock lock = kept.lock(first);
        lock.lock();
        try {
            if (ended.contains(first)) {
                return; // nothing is written of it, as an update of no row
            }
            kept.changed(first);
            try {
                sessions.save(session);
            } catch (RuntimeException | Error e) {
                kept.unsure(first);
                throw e;
            } finally {
                kept.changed(first);
            }
        } finally {
            lock.unlock();
        }
        if (!first.equals(id)) {
            kept.changed(id);
        }
    }

    /**
     * Saves a request's copy of a kept session: nothing but when it was used, unless the request changed it since it
     * read the session, or since it saved it last.
     */
    private void saveKept(Kept copy) {
        KeptSessions.Entry entry = copy.entry;
        Map<String, Change> changes = copy.changes(write);
        boolean asLong = copy.maxInactive.equals(copy.savedMaxInactive);
        if (changes.isEmpty() && asLong && copy.newId == null) {
            if (!copy.saved) {
                kept.used(entry, copy.lastAccessed);
            }
            return;
        }
        String id = copy.savedId;
        ReentrantLock lock = kept.lock(id);
        lock.lock();
        try {
            kept.changed(id);
            try {
                if (!copy.saved) {
                    // So that the database does not find it unused for longer than it was, and ended
                    kept.write(entry, copy.lastAccessed);
                }
                S fresh = ended.contains(id) ? null : sessions.findById(id);
                if (fresh == null) {
                    copy.saved(changes); // ended meanwhile: nothing is written of it, as an update of no row
                    return;
                }
                Set<String> there = fresh.getAttributeNames();
                changes.forEach((name, change) -> {
                    // One the session had and another request removed since stays removed, as an update of no row
                    if (there.contains(name) || !copy.savedAttributes.containsKey(name)) {
                        fresh.setAttribute(name, change.value().orElse(null));
                    }
                });
                if (!asLong) {
                    fresh.setMaxInactiveInterval(copy.maxInactive);
                }
                fresh.setLastAccessedTime(copy.lastAccessed);
                if (copy.newId != null) {
                    ids.being(copy.newId, fresh::changeSessionId);
                }
                sessions.save(fresh);
            } catch (RuntimeException | Error e) {
                kept.unsure(id);
                throw e;
            } finally {
                kept.changed(id);
            }
        } finally {
            lock.unlock();
        }
        if (copy.newId != null) {
            kept.changed(copy.newId);
        }
        copy.saved(changes);
    }

    /** Deletes the session; one ended for good ({@link #endForGood}) is no session any more, and is left to that. */
    @Override
    public void deleteById(@NonNull String id) {
        if (!ended.contains(id)) {
            deleteRow(id);
        }
    }

    /**
     * Ends sessions for good, at once and without the database: they are found no more, and nothing is written of them.
     * Their rows are to be deleted then ({@link #deleteEnded(Collection)}).
     */
    void endHere(@NonNull Collection<String> ids) {
        // No lock is waited for: who holds one may be waiting for the database. Who is writing one of them now writes
        // to a row that is deleted then
        ended.addAll(ids);
        ids.forEach(kept::changed);
    }

    /**
     * Ends the session for good, as its browser signs out: it has ended also when the database fails, which is thrown,
     * and its row is deleted later then ({@link #deleteEnded()}). Whoever was moving the browser is done after this.
     */
    void endForGood(@NonNull String id) {
        endHere(List.of(id));
        deleteEnded(List.of(id));
    }

    /**
     * Deletes the rows of sessions ended with {@link #endHere}. One that cannot be deleted keeps none of the others,
     * but a database that gives no connection is not asked for the rest, each of which would wait for one as long; those
     * left are deleted later ({@link #deleteEnded()}). The first failure is thrown once all is done.
     */
    void deleteEnded(@NonNull Collection<String> ids) {
        RuntimeException first = null;
        for (String id : ids) {
            try {
                deleteRow(id);
                ended.remove(id);
            } catch (RuntimeException e) {
                if (first == null) {
                    first = e;
                } else if (first != e) {
                    first.addSuppressed(e);
                }
                if (DatabaseAway.gaveNoConnection(e)) {
                    break;
                }
            }
        }
        if (first != null) {
            throw first;
        }
    }

    /** Deletes the rows left of sessions that have ended, as the database failed then ({@link SignInSessions}). */
    void deleteEnded() {
        if (!ended.isEmpty()) {
            deleteEnded(List.copyOf(ended));
        }
    }

    private void deleteRow(String id) {
        ReentrantLock lock = kept.lock(id);
        lock.lock();
        try {
            kept.changed(id);
            try {
                sessions.deleteById(id);
            } catch (RuntimeException | Error e) {
                kept.unsure(id);
                throw e;
            } finally {
                kept.changed(id);
            }
        } finally {
            lock.unlock();
        }
    }

    /**
     * Ends the session, whose browser is being moved to another; the names of what it held as it ended, null when it
     * had ended already: then this is no move of it, and whoever ended it says where its browser went. Reading and
     * ending it are one step for whoever else writes the session. What of that is taken along, of the names in {@code
     * taking}, is remembered for a while ({@link #movedWith}), as is whether a sign-in moves it ({@link
     * #movedBySignIn}). Whoever moves it says where to ({@link #movedTo}), and when that is done ({@link
     * #moveAnswered}).
     */
    @Nullable Set<String> end(@NonNull String id, @NonNull Set<String> taking, boolean signIn) {
        ReentrantLock lock = kept.lock(id);
        lock.lock();
        try {
            Copy now = findById(id);
            if (now == null) {
                deleteById(id); // a row that has run out, say
                return null;
            }
            Set<String> held = Set.copyOf(now.getAttributeNames());
            Set<String> taken = held.stream().filter(taking::contains).collect(Collectors.toUnmodifiableSet());
            // Before it ends, so that nobody finds it gone and is not told of the move
            remember(id, new Moved(taken, signIn, kept.now(), null, null));
            try {
                deleteById(id);
            } catch (RuntimeException | Error e) {
                forget(id); // nobody is moved then
                throw e;
            }
            return held;
        } finally {
            lock.unlock();
        }
    }

    /**
     * The names of what the session's browser took along when it was moved to another a moment ago, and has there still;
     * none for one that ended otherwise. Whoever finds a session gone is told of the move that ended it. While the
     * request that moves it is under way that is all it takes along, as the new session is saved only as it ends; none
     * once that request failed to save it, or had its answer long ago ({@link #MOVE_ANSWERED}).
     */
    @NonNull Set<String> movedWith(@NonNull String id) {
        Moved move = move(id);
        if (move == null) {
            return Set.of();
        }
        if (move.answered() == null || move.to() == null) {
            return move.taken();
        }
        if (!move.answered().plus(MOVE_ANSWERED).isAfter(kept.now())) {
            return Set.of();
        }
        Set<String> there;
        try {
            Copy now = findById(move.to());
            there = now == null ? movedWith(move.to()) : now.getAttributeNames();
        } catch (RuntimeException e) {
            return move.taken(); // not known: nobody is told that it is gone
        }
        return move.taken().stream().filter(there::contains).collect(Collectors.toUnmodifiableSet());
    }

    /** Whether a sign-in moved the session's browser to another a short while ago, or is doing so. */
    boolean movedBySignIn(@NonNull String id) {
        Moved move = move(id);
        return move != null && move.signIn() && stands(move);
    }

    /**
     * Whether a sign-in is moving the session's browser to another, or was answered a moment ago: a request that comes
     * with the session now left before the browser had that answer.
     */
    boolean beingMovedBySignIn(@NonNull String id) {
        Moved move = move(id);
        return move != null && move.signIn()
                && (move.answered() == null || move.answered().plus(MOVE_ANSWERED).isAfter(kept.now()))
                && stands(move);
    }

    /**
     * Whether the move is under way, or its new session was saved, and is there or has been moved on from. One that
     * could not be saved is no move.
     */
    private boolean stands(Moved move) {
        return move.answered() == null || move.to() == null || saved(move.to());
    }

    /** Whether there is a session with the id, or its browser has been moved on from it; true when not known. */
    private boolean saved(String id) {
        try {
            return findById(id) != null || move(id) != null;
        } catch (RuntimeException e) {
            return true;
        }
    }

    /** The browser of the session {@code from} is moved to {@code to}, a session its request has made. */
    void movedTo(@NonNull String from, @NonNull String to) {
        requests.moved(from, to);
        synchronized (moved) {
            moved.computeIfPresent(from, (_, move) ->
                    new Moved(move.taken(), move.signIn(), move.at(), to, move.answered()));
        }
    }

    /**
     * The request that moved the session's browser has ended, its new session saved, or not (see {@link #stands}): one
     * that never made a new session is no move. One that could not be saved ends for good: the request saves it once
     * more as the answer to that failure is sent, and whoever left in between was told that nothing was left.
     */
    void moveAnswered(@NonNull String from) {
        Moved made = move(from);
        if (made != null && made.to() != null && !saved(made.to())) {
            endHere(List.of(made.to()));
        }
        synchronized (moved) {
            moved.computeIfPresent(from, (_, move) -> move.to() == null ? null
                    : new Moved(move.taken(), move.signIn(), move.at(), move.to(), kept.now()));
        }
    }

    private @Nullable Moved move(String id) {
        synchronized (moved) {
            Moved move = moved.get(id);
            return move == null || !remembered(move) ? null : move;
        }
    }

    private void remember(String id, Moved move) {
        synchronized (moved) {
            moved.put(id, move);
            Iterator<Moved> oldest = moved.values().iterator();
            while (oldest.hasNext() && (!remembered(oldest.next()) || moved.size() > MOST_MOVES)) {
                oldest.remove();
            }
        }
    }

    private void forget(String id) {
        synchronized (moved) {
            moved.remove(id);
        }
    }

    private boolean remembered(Moved move) {
        return move.at().plus(MOVE_REMEMBERED).isAfter(kept.now());
    }

    /**
     * Removes an attribute from the session as it is stored now, rather than as the request ends; whether there was a
     * session to remove it from.
     */
    boolean removeNow(@NonNull String id, @NonNull String attribute) {
        ReentrantLock lock = kept.lock(id);
        lock.lock();
        try {
            Copy now = findById(id);
            if (now == null) {
                return false;
            }
            now.removeAttribute(attribute);
            save(now);
            return true;
        } finally {
            lock.unlock();
        }
    }

    /** Whether there is a session with the id that lacks the attribute; false when there is none. */
    boolean lacks(@NonNull String id, @NonNull String attribute) {
        Copy now = findById(id);
        return now != null && !now.getAttributeNames().contains(attribute);
    }

    /**
     * Asked of the database, which has every session, and each as it is: none of them is kept by this. One that has
     * ended here is left out.
     */
    @Override
    public @NonNull Map<String, Copy> findByIndexNameAndIndexValue(@NonNull String indexName,
                                                                   @NonNull String indexValue) {
        Map<String, Copy> found = new HashMap<>();
        sessions.findByIndexNameAndIndexValue(indexName, indexValue)
                .forEach((id, session) -> {
                    if (!ended.contains(id)) {
                        found.put(id, new PassedOn<>(session, id));
                    }
                });
        return found;
    }

    /** A copy of a session that is not kept: the database's own, read and saved as Spring Session does. */
    private static final class PassedOn<S extends Session> implements Copy {

        private final S session;
        /** The id it was read under; null for a new one. */
        private final @Nullable String readId;

        PassedOn(S session, @Nullable String readId) {
            this.session = session;
            this.readId = readId;
        }

        @Override
        public String getId() {
            return session.getId();
        }

        @Override
        public String changeSessionId() {
            return session.changeSessionId();
        }

        @Override
        public <T> @Nullable T getAttribute(String attributeName) {
            return session.getAttribute(attributeName);
        }

        @Override
        public Set<String> getAttributeNames() {
            return session.getAttributeNames();
        }

        @Override
        public void setAttribute(String attributeName, @Nullable Object attributeValue) {
            session.setAttribute(attributeName, attributeValue);
        }

        @Override
        public void removeAttribute(String attributeName) {
            session.removeAttribute(attributeName);
        }

        @Override
        public Instant getCreationTime() {
            return session.getCreationTime();
        }

        @Override
        public void setLastAccessedTime(Instant lastAccessedTime) {
            session.setLastAccessedTime(lastAccessedTime);
        }

        @Override
        public Instant getLastAccessedTime() {
            return session.getLastAccessedTime();
        }

        @Override
        public void setMaxInactiveInterval(Duration interval) {
            session.setMaxInactiveInterval(interval);
        }

        @Override
        public Duration getMaxInactiveInterval() {
            return session.getMaxInactiveInterval();
        }

        @Override
        public boolean isExpired() {
            return session.isExpired();
        }
    }

    /**
     * What a request changed an attribute to, none ({@code Optional.empty}) for one it removed; and that as it is
     * stored, null for one removed.
     */
    private record Change(Optional<Object> value, byte @Nullable [] stored) {
    }

    /**
     * A request's copy of a kept session: what was kept when the request read it, with the request's own changes.
     * Each copy reads its attributes from what is stored, so no object is shared between requests.
     */
    private static final class Kept implements Copy {

        private final KeptSessions.Entry entry;
        private final KeptSessions kept;
        private final NextSessionId ids;
        private final Function<byte[], @Nullable Object> stored;
        /** The attributes read so far; none ({@code Optional.empty}) for one that is not there or cannot be read. */
        private final Map<String, Optional<Object>> read = new HashMap<>();
        /** The attributes this request set, and removed ({@code Optional.empty}), in that order. */
        private final Map<String, Optional<Object>> changed = new LinkedHashMap<>();
        private Instant lastAccessed;
        private Duration maxInactive;
        private @Nullable String newId;
        /** Whether the request saved a change; what of the session is saved is then what follows, not the entry. */
        private boolean saved;
        private Map<String, byte[]> savedAttributes;
        private Duration savedMaxInactive;
        private String savedId;

        Kept(KeptSessions.Entry entry, KeptSessions kept, NextSessionId ids,
             Function<byte[], @Nullable Object> stored) {
            this.entry = entry;
            this.kept = kept;
            this.ids = ids;
            this.stored = stored;
            this.lastAccessed = entry.lastAccessed();
            this.maxInactive = entry.maxInactive();
            this.savedAttributes = entry.attributes();
            this.savedMaxInactive = entry.maxInactive();
            this.savedId = entry.id();
        }

        /**
         * What this request changed of the session as it was kept, or as the request saved it last: not an attribute
         * set to what is stored already, nor one removed that was not there.
         */
        Map<String, Change> changes(Function<Object, byte[]> write) {
            Map<String, Change> changes = new LinkedHashMap<>();
            changed.forEach((name, value) -> {
                byte[] now = value.map(write).orElse(null);
                if (!Arrays.equals(savedAttributes.get(name), now)) {
                    changes.put(name, new Change(value, now));
                }
            });
            return changes;
        }

        /**
         * All this request changed until now, these attributes among it, is saved, or the session has ended: none of
         * it is written again, over what another request changed since. The request still reads it as it is.
         */
        void saved(Map<String, Change> changes) {
            Map<String, byte[]> attributes = new HashMap<>(savedAttributes);
            changes.forEach((name, change) -> {
                if (change.stored() == null) {
                    attributes.remove(name);
                } else {
                    attributes.put(name, change.stored());
                }
            });
            savedAttributes = attributes;
            savedMaxInactive = maxInactive;
            savedId = getId();
            newId = null;
            saved = true;
        }

        @Override
        public String getId() {
            return newId != null ? newId : savedId;
        }

        @Override
        public String changeSessionId() {
            newId = ids.generate();
            return newId;
        }

        @Override
        @SuppressWarnings("unchecked") // as every session: the caller names the type it stored
        public <T> @Nullable T getAttribute(String attributeName) {
            Optional<Object> set = changed.get(attributeName);
            if (set != null) {
                return (T) set.orElse(null);
            }
            return (T) read.computeIfAbsent(attributeName, name -> {
                byte[] bytes = entry.attributes().get(name);
                return bytes == null ? Optional.empty() : Optional.ofNullable(stored.apply(bytes));
            }).orElse(null);
        }

        @Override
        public Set<String> getAttributeNames() {
            Set<String> names = new HashSet<>(entry.attributes().keySet());
            changed.forEach((name, value) -> {
                if (value.isPresent()) {
                    names.add(name);
                } else {
                    names.remove(name);
                }
            });
            return names;
        }

        @Override
        public void setAttribute(String attributeName, @Nullable Object attributeValue) {
            changed.put(attributeName, Optional.ofNullable(attributeValue));
        }

        @Override
        public void removeAttribute(String attributeName) {
            setAttribute(attributeName, null);
        }

        @Override
        public Instant getCreationTime() {
            return entry.created();
        }

        @Override
        public void setLastAccessedTime(Instant lastAccessedTime) {
            this.lastAccessed = lastAccessedTime;
        }

        @Override
        public Instant getLastAccessedTime() {
            return lastAccessed;
        }

        @Override
        public void setMaxInactiveInterval(Duration interval) {
            this.maxInactive = interval;
        }

        @Override
        public Duration getMaxInactiveInterval() {
            return maxInactive;
        }

        @Override
        public boolean isExpired() {
            return !maxInactive.isNegative() && kept.now().minus(maxInactive).compareTo(lastAccessed) >= 0;
        }
    }

    /** The same sessions in the database, kept elsewhere: for tests, which decide when what waits is written. */
    KeptSessionRepository<S> keptIn(KeptSessions elsewhere) {
        return new KeptSessionRepository<>(sessions, elsewhere, ids, write, read, requests);
    }

    /** Whether the copy is of a kept session, for tests. */
    static boolean isKept(Session copy) {
        return copy instanceof Kept;
    }
}
