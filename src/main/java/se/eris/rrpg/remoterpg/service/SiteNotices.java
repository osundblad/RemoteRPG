package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * The notices the admins put at the top of the home page for everybody, such as an evening the server will be down or
 * a change to the terms of use; those that are more than news show on the board too. Each has a level and a short text
 * in Markdown, {@value #MAX_LENGTH} characters at most, and stays up until it is taken down, by an admin or at the
 * time it was given. At most {@value #MAX_UP} are up at once, as they stand above what people come to the page for.
 * Kept in the database ({@code home_notice}) and, as every open home page and board asks for them each minute, in this
 * server's memory too (one instance, see CLAUDE.md), where they are read before it takes its first request.
 */
@Service
public class SiteNotices implements SmartInitializingSingleton {

    public static final int MAX_LENGTH = 500;
    public static final int MAX_UP = 3;
    /** How far ahead a notice may be given a time to be taken down. */
    static final Duration LONGEST_UP = Duration.ofDays(366);
    /** How many of the notices taken down last can be put back (Undo); forgotten when the server restarts. */
    static final int KEPT_FOR_UNDO = 10;

    /** How much a notice matters, the most severe first: the order they are shown in. */
    public enum Level {
        /** People cannot play, or must act now. */
        CRITICAL,
        /** Something is limited, or will be. */
        WARNING,
        /** News. */
        INFO
    }

    /**
     * A notice: its text as written (Markdown), when it was put up, and when it is taken down by itself (null: not
     * until an admin does).
     */
    public record Notice(@NonNull UUID id, @NonNull Level level, @NonNull String text, @NonNull Instant putUpAt,
                         @Nullable Instant takeDownAt) {

        private boolean upAt(Instant now) {
            return takeDownAt == null || takeDownAt.isAfter(now);
        }
    }

    /** The most severe first, and of a level the one put up last. */
    private static final Comparator<Notice> SHOWN_ORDER = Comparator.comparing(Notice::level)
            .thenComparing(Notice::putUpAt, Comparator.reverseOrder())
            .thenComparing(Notice::id);

    private final JdbcTemplate jdbc;
    /** The connections come with auto-commit off (see application.yaml): a change is written in a transaction. */
    private final TransactionTemplate transaction;
    private final Clock clock;
    /** The notices as last read or written, in the order shown, those whose time has passed too; null until read. */
    private volatile @Nullable List<Notice> known;
    /** The notices taken down last, by id, the oldest first. */
    private final Map<UUID, Notice> takenDown = new LinkedHashMap<>();

    @Autowired
    public SiteNotices(JdbcTemplate jdbc, PlatformTransactionManager transactions) {
        this(jdbc, transactions, Clock.systemUTC());
    }

    public SiteNotices(JdbcTemplate jdbc, PlatformTransactionManager transactions, Clock clock) {
        this.jdbc = jdbc;
        this.transaction = new TransactionTemplate(transactions);
        this.clock = clock;
    }

    /**
     * Reads the notices as the server starts, before it takes requests: anybody may ask for them, as often as they
     * like, so no request is to wait for the database.
     */
    @Override
    public void afterSingletonsInstantiated() {
        read();
    }

    /** The notices up now, in the order they are shown: the most severe first, then the one put up last. */
    public @NonNull List<Notice> up() {
        Instant now = clock.instant();
        return all().stream().filter(notice -> notice.upAt(now)).toList();
    }

    /**
     * Puts up a notice, its text trimmed. 400 for a text that is blank or too long, no level, or a time to take it
     * down that has passed or is more than a year away; 409 when {@value #MAX_UP} are up already.
     */
    public synchronized @NonNull Notice putUp(@Nullable Level level, @Nullable String text,
                                              @Nullable Instant takeDownAt) {
        Notice notice = checked(UUID.randomUUID(), level, text, now(), takeDownAt);
        requireRoom();
        insert(notice);
        return notice;
    }

    /**
     * Changes a notice that is up; it keeps its age, and so its place among those of its level. 404 when it was taken
     * down meanwhile, 400 as {@link #putUp}.
     */
    public synchronized @NonNull Notice change(@NonNull UUID id, @Nullable Level level, @Nullable String text,
                                               @Nullable Instant takeDownAt) {
        Notice before = up().stream().filter(notice -> notice.id().equals(id)).findFirst()
                .orElseThrow(() -> Errors.notFound("This notice was taken down meanwhile"));
        Notice after = checked(id, level, text, before.putUpAt(), takeDownAt);
        transaction.executeWithoutResult(_ -> jdbc.update(
                "update home_notice set level = ?, text = ?, take_down_at = ? where id = ?",
                after.level().name(), after.text(), timestamp(after.takeDownAt()), id));
        List<Notice> changed = without(id);
        changed.add(after);
        keep(changed);
        return after;
    }

    /**
     * Takes a notice down, and tells whether it was up until then: not when an admin took it down already, or its time
     * has passed. {@link #putBack} undoes it.
     */
    public synchronized boolean takeDown(@NonNull UUID id) {
        Notice notice = all().stream().filter(n -> n.id().equals(id)).findFirst().orElse(null);
        if (notice == null) {
            return false;
        }
        boolean wasUp = notice.upAt(clock.instant()); // before the database is waited for
        transaction.executeWithoutResult(_ -> jdbc.update("delete from home_notice where id = ?", id));
        keep(without(id));
        takenDown.put(id, notice);
        if (takenDown.size() > KEPT_FOR_UNDO) {
            takenDown.remove(takenDown.keySet().iterator().next());
        }
        return wasUp;
    }

    /**
     * Puts back a notice just taken down, as it was, and tells whether it did: nothing when it is up already. 404 when
     * it is no longer known or its time has passed, 409 when {@value #MAX_UP} others are up.
     */
    public synchronized boolean putBack(@NonNull UUID id) {
        if (up().stream().anyMatch(notice -> notice.id().equals(id))) {
            return false;
        }
        Notice notice = takenDown.get(id);
        if (notice == null || !notice.upAt(clock.instant())) {
            throw Errors.notFound("This notice can no longer be put back");
        }
        requireRoom();
        insert(notice);
        takenDown.remove(id);
        return true;
    }

    private void requireRoom() {
        if (up().size() >= MAX_UP) {
            throw Errors.conflict("At most " + MAX_UP + " notices are up at once: take one down first");
        }
    }

    /** Writes a notice that is not up, and clears away those whose time has passed. */
    private void insert(Notice notice) {
        Instant now = clock.instant();
        transaction.executeWithoutResult(_ -> {
            jdbc.update("delete from home_notice where take_down_at <= ?", Timestamp.from(now));
            jdbc.update("insert into home_notice (id, level, text, put_up_at, take_down_at) values (?, ?, ?, ?, ?)",
                    notice.id(), notice.level().name(), notice.text(), Timestamp.from(notice.putUpAt()),
                    timestamp(notice.takeDownAt()));
        });
        List<Notice> changed = new ArrayList<>(all().stream().filter(other -> other.upAt(now)).toList());
        changed.add(notice);
        keep(changed);
    }

    private Notice checked(UUID id, @Nullable Level level, @Nullable String text, Instant putUpAt,
                           @Nullable Instant takeDownAt) {
        if (level == null) {
            throw Errors.badRequest("Choose the notice's level");
        }
        String trimmed = text == null ? "" : text.strip();
        if (trimmed.isEmpty()) {
            throw Errors.badRequest("Write the notice first");
        }
        if (trimmed.length() > MAX_LENGTH) {
            throw Errors.badRequest("A notice is at most " + MAX_LENGTH + " characters");
        }
        if (trimmed.codePoints().anyMatch(cp -> Character.getType(cp) == Character.SURROGATE)) {
            throw Errors.badRequest("The notice holds half a character, which cannot be saved");
        }
        Instant now = clock.instant();
        if (takeDownAt != null && !takeDownAt.isAfter(now)) {
            throw Errors.badRequest("The time to take the notice down has passed");
        }
        if (takeDownAt != null && takeDownAt.isAfter(now.plus(LONGEST_UP))) {
            throw Errors.badRequest("A notice is taken down within a year");
        }
        return new Notice(id, level, trimmed, putUpAt,
                takeDownAt == null ? null : takeDownAt.truncatedTo(ChronoUnit.MICROS));
    }

    private List<Notice> all() {
        List<Notice> notices = known;
        return notices != null ? notices : read();
    }

    /** Reads the notices, unless they have been read; in turn with the changes, so none is lost. */
    private synchronized List<Notice> read() {
        List<Notice> notices = known;
        if (notices == null) {
            notices = jdbc.query("select id, level, text, put_up_at, take_down_at from home_notice", (row, _) -> {
                Timestamp takeDownAt = row.getTimestamp("take_down_at");
                return new Notice(row.getObject("id", UUID.class), Level.valueOf(row.getString("level")),
                        row.getString("text"), row.getTimestamp("put_up_at").toInstant(),
                        takeDownAt == null ? null : takeDownAt.toInstant());
            }).stream().sorted(SHOWN_ORDER).toList();
            known = notices;
        }
        return notices;
    }

    private List<Notice> without(UUID id) {
        return new ArrayList<>(all().stream().filter(notice -> !notice.id().equals(id)).toList());
    }

    /** The notices as just written: kept only once they are, so a failure leaves them as they were. */
    private void keep(List<Notice> notices) {
        known = notices.stream().sorted(SHOWN_ORDER).toList();
    }

    /** Now, as precisely as the database keeps it. */
    private Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }

    private static @Nullable Timestamp timestamp(@Nullable Instant at) {
        return at == null ? null : Timestamp.from(at);
    }
}
