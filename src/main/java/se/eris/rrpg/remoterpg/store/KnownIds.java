package se.eris.rrpg.remoterpg.store;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;

import java.sql.PreparedStatement;
import java.util.Collection;
import java.util.Collections;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.Executor;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLongArray;
import java.util.function.BooleanSupplier;
import java.util.function.LongSupplier;
import java.util.function.Supplier;

/**
 * Which ids the things of a kind have, anywhere: in the campaigns in memory and in the database. It answers one
 * question without asking the database, that an id is nobody's: the id a client made for a new stroke, wall or note
 * is free, and a command on a thing that is gone finds nothing. That an id is somebody's it only says as "may be"
 * (then the database is asked, as before).
 *
 * <p>Per kind a set of bits (a Bloom filter), filled in the background once the server has started with the kind's ids
 * in the database (one read of the table's ids) and those in memory, and with every id made after that. Until it is
 * filled any id may be somebody's. This holds because nothing else writes the play state's tables. An id is never
 * taken out, so a deleted thing's stays "may be"; those deleted lately are remembered apart ({@link #gone}).
 */
final class KnownIds {

    private static final Logger LOG = LoggerFactory.getLogger(KnownIds.class);
    /** The rows fetched at a time while a table's ids are read. */
    private static final int FETCH = 10_000;
    /** The fewest bits of a set: for 32 000 ids at 32 bits each. */
    private static final long MIN_BITS = 1L << 20;
    /** The most bits of a set (64 MB): past 16 million ids the answer is "may be" more often. */
    private static final long MAX_BITS = 1L << 29;
    /** How many of its bits an id sets. */
    private static final int HASHES = 8;
    /** Told apart from zero, which mixes to zero (the golden ratio's bits). */
    private static final long GOLDEN = 0x9e3779b97f4a7c15L;
    /** How many deleted ids are remembered per set; past it they are forgotten, and asked about as before. */
    static final int MAX_GONE = 50_000;
    /** How long after a failure at the earliest a set's ids are read again: anybody's commands may ask for it. */
    static final long RETRY_MS = 10_000;

    /** The ids of one kind. */
    private static final class Ids {
        private final AtomicLongArray bits;
        private final long mask;
        private final Set<UUID> gone = ConcurrentHashMap.newKeySet();
        /** Whether every id in the database is in: until then, any id may be somebody's. */
        private volatile boolean complete;

        Ids(long count) {
            long size = Long.highestOneBit(Math.clamp(count * 32, MIN_BITS, MAX_BITS) - 1) << 1;
            bits = new AtomicLongArray((int) (size >>> 6));
            mask = size - 1;
        }

        void add(UUID id) {
            long first = first(id);
            long step = step(first);
            for (int i = 0; i < HASHES; i++) {
                long bit = (first + i * step) & mask;
                bits.accumulateAndGet((int) (bit >>> 6), 1L << (bit & 63), (old, one) -> old | one);
            }
            gone.remove(id);
        }

        boolean mayHold(UUID id) {
            long first = first(id);
            long step = step(first);
            for (int i = 0; i < HASHES; i++) {
                long bit = (first + i * step) & mask;
                if ((bits.get((int) (bit >>> 6)) & 1L << (bit & 63)) == 0) {
                    return false;
                }
            }
            return true;
        }

        /** Where an id's first bit is: told by all of the id, as a client may choose its ids (alike but for a bit). */
        private static long first(UUID id) {
            return mix(id.getLeastSignificantBits() ^ mix(id.getMostSignificantBits() + GOLDEN));
        }

        /** How far apart an id's bits are: odd, so that they differ. */
        private static long step(long first) {
            return mix(first + GOLDEN) | 1;
        }

        /** Spreads a value over all the bits (the finisher of MurmurHash3). */
        private static long mix(long value) {
            long mixed = value;
            mixed ^= mixed >>> 33;
            mixed *= 0xff51afd7ed558ccdL;
            mixed ^= mixed >>> 33;
            mixed *= 0xc4ceb9fe1a85ec53L;
            mixed ^= mixed >>> 33;
            return mixed;
        }
    }

    private final JdbcTemplate jdbc;
    private final ConcurrentMap<String, Ids> sets = new ConcurrentHashMap<>();
    /** The sets being filled, or about to be. */
    private final Set<String> filling = ConcurrentHashMap.newKeySet();
    private final Executor background;
    private final LongSupplier clock;
    /** When the sets whose ids could not be read are begun again at the earliest. */
    private final Map<String, Long> retryAt = new ConcurrentHashMap<>();

    /** With the ids read by {@code background}, one set after another. */
    KnownIds(JdbcTemplate jdbc, Executor background, LongSupplier clock) {
        this.jdbc = jdbc;
        this.clock = clock;
        this.background = background;
    }

    /** A thread for the reading, which ends when there is nothing to read. */
    static Executor aThread() {
        ThreadPoolExecutor thread = new ThreadPoolExecutor(1, 1, 10, TimeUnit.SECONDS, new LinkedBlockingQueue<>(),
                Thread.ofPlatform().name("known-ids").daemon().factory());
        thread.allowCoreThreadTimeOut(true);
        return thread;
    }

    /**
     * Whether an id of the set may be somebody's; false when it is nobody's for sure. Until the set is filled any may
     * be, and whoever asks waits for nobody; one that is not being filled (its ids could not be read) is begun again,
     * {@link #RETRY_MS} later at the earliest, however many ask.
     */
    boolean mayExist(IdSet set, UUID id) {
        if (!isFilled(set.name()) && clock.getAsLong() >= retryAt.getOrDefault(set.name(), 0L)) {
            fill(set);
        }
        Ids ids = sets.get(set.name());
        return ids == null || !ids.complete || !ids.gone.contains(id) && ids.mayHold(id);
    }

    /** Whether all the ids of the set are known. */
    boolean isFilled(String set) {
        Ids ids = sets.get(set);
        return ids != null && ids.complete;
    }

    /**
     * A set of ids: those {@code inMemory} gives and those {@code idsSql} selects (one column; with {@code countSql}
     * their number, to size the set by).
     */
    record IdSet(String name, String countSql, String idsSql, Supplier<? extends Collection<UUID>> inMemory) {
    }

    /** Has the set filled in the background, unless it is or is about to be. */
    void fill(IdSet set) {
        if (!filling.add(set.name())) {
            return;
        }
        background.execute(() -> {
            try {
                if (!isFilled(set.name())) {
                    read(set);
                }
            } catch (RuntimeException e) {
                retryAt.put(set.name(), clock.getAsLong() + RETRY_MS);
                LOG.warn("The ids of each {} could not be read; the database is asked about each until they are: {}",
                        set.name(), e.toString());
            } finally {
                filling.remove(set.name());
            }
        });
    }

    private void read(IdSet set) {
        Long count = jdbc.queryForObject(set.countSql(), Long.class);
        Ids ids = new Ids(count == null ? 0 : count);
        // In place before the ids are read, so that one made meanwhile is added to it (see added); those made before
        // are in memory, or written by now.
        sets.put(set.name(), ids);
        set.inMemory().get().forEach(ids::add);
        jdbc.query(connection -> {
            PreparedStatement statement = connection.prepareStatement(set.idsSql());
            statement.setFetchSize(FETCH);
            return statement;
        }, rows -> {
            UUID id = rows.getObject(1, UUID.class);
            if (id != null) {
                ids.add(id);
            }
        });
        ids.complete = true;
    }

    /** A thing with the id was made (or is in memory): the id may be somebody's from now on. */
    void added(String set, UUID id) {
        Ids ids = sets.get(set);
        if (ids != null) {
            ids.add(id);
        }
    }

    /**
     * The thing with the id was deleted: the id is nobody's, until one is made with it again. {@code madeAgain} says
     * whether one has been already, by another campaign that found the id free meanwhile: it is asked last, so that
     * whichever comes first, that one's {@link #added} or this, the id may be somebody's.
     */
    void removed(String set, UUID id, BooleanSupplier madeAgain) {
        Ids ids = sets.get(set);
        if (ids != null) {
            if (ids.gone.size() >= MAX_GONE) {
                ids.gone.clear();
            }
            ids.gone.add(id);
            if (madeAgain.getAsBoolean()) {
                ids.add(id);
            }
        }
    }

    /** The ids deleted lately that are remembered of a set, for tests. */
    Set<UUID> gone(String set) {
        Ids ids = sets.get(set);
        return ids == null ? Set.of() : Collections.unmodifiableSet(ids.gone);
    }
}
