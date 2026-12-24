package se.eris.rrpg.remoterpg.repository;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.dto.CombatLogLine;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static se.eris.rrpg.remoterpg.repository.DiceRollLogRepository.time;

/**
 * The campaigns' fights and their logs as the database keeps them (tables fight and fight_log_line), for a year. Not
 * play state: each change is a transaction of its own, whatever the caller is in, as the lines are written once the
 * change that made them has committed.
 */
@Repository
public class FightLogRepository {

    /** The longest line kept; longer ones are cut (names are shorter than this). */
    static final int MAX_TEXT = 400;
    /** The most fights read of a campaign, a hundred for each week of a year; the latest. */
    public static final int MAX_FIGHTS = 5_000;

    private final JdbcTemplate jdbc;
    private final TransactionTemplate own;

    public FightLogRepository(JdbcTemplate jdbc, PlatformTransactionManager transactions) {
        this.jdbc = jdbc;
        this.own = new TransactionTemplate(transactions);
        this.own.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    /**
     * A fight: on which map, when it started and ended (null while it goes on, or when that was never known), and when
     * the first and the last line of its log came that the players got (null: none).
     */
    public record Fight(UUID id, UUID mapId, Instant startedAt, Instant endedAt, Instant seenFrom, Instant seenTo) {

        /** Whether the players got any line of its log. */
        public boolean seen() {
            return seenFrom != null;
        }
    }

    /** A line of a fight's log, with the fight it is of. */
    public record Line(UUID fightId, CombatLogLine line) {
    }

    /**
     * A fight starts on the map: any other the map has going on ends (one the server never saw end, as the map was
     * deleted mid-fight or the server stopped). Gives the new fight's id.
     */
    public UUID start(UUID sessionId, UUID mapId, Instant at) {
        UUID id = UUID.randomUUID();
        own.executeWithoutResult(_ -> {
            jdbc.update("update fight set ended_at = ? where map_id = ? and ended_at is null", time(at), mapId);
            jdbc.update("insert into fight (id, session_id, map_id, started_at) values (?, ?, ?, ?)", id, sessionId,
                    mapId, time(at));
        });
        return id;
    }

    /** The fight on the map ends. */
    public void end(UUID mapId, Instant at) {
        own.executeWithoutResult(_ -> jdbc.update("update fight set ended_at = ? where map_id = ? and ended_at is null",
                time(at), mapId));
    }

    /** The fight going on on the map, as far as the log knows. */
    public Optional<UUID> going(UUID mapId) {
        return jdbc.queryForList("select id from fight where map_id = ? and ended_at is null and deleted_at is null"
                + " order by started_at desc limit 1", UUID.class, mapId).stream().findFirst();
    }

    /** Adds lines to the fight's log. */
    public void add(UUID fightId, List<CombatLogLine> lines) {
        own.executeWithoutResult(_ -> jdbc.batchUpdate("insert into fight_log_line (fight_id, at, round, text, gm_only)"
                + " values (?, ?, ?, ?, ?)", lines.stream().map(l -> new Object[]{fightId, time(l.at()), l.round(),
                cut(l.text()), l.gmOnly()}).toList()));
    }

    /** The fight's latest lines, at most {@code max}, oldest first. */
    public List<CombatLogLine> latest(UUID fightId, int max) {
        List<CombatLogLine> lines = new ArrayList<>(jdbc.query("select at, round, text, gm_only from fight_log_line"
                + " where fight_id = ? order by seq desc limit ?", (rs, _) -> line(rs), fightId, max));
        Collections.reverse(lines);
        return lines;
    }

    /**
     * The campaign's fights that started since {@code since}, and before {@code until} when there is one, the earliest
     * first; not those deleted. Of more than {@link #MAX_FIGHTS}, the latest.
     */
    public List<Fight> fights(UUID sessionId, Instant since, @Nullable Instant until) {
        OffsetDateTime before = until == null ? null : time(until);
        return jdbc.query("select f.id, f.map_id, f.started_at, f.ended_at, min(l.at), max(l.at)"
                        + " from (select id, map_id, started_at, ended_at from fight"
                        + " where session_id = ? and deleted_at is null and started_at >= ?"
                        + " and (cast(? as timestamptz) is null or started_at < ?)"
                        + " order by started_at desc limit " + MAX_FIGHTS + ") f"
                        + " left join fight_log_line l on l.fight_id = f.id and not l.gm_only"
                        + " group by f.id, f.map_id, f.started_at, f.ended_at order by f.started_at",
                (rs, _) -> new Fight(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), instant(rs, 3),
                        instant(rs, 4), instant(rs, 5), instant(rs, 6)), sessionId, time(since), before, before);
    }

    /**
     * The lines of these fights, in the order written: the first {@code max}, and without {@code all} not the GM's.
     */
    public List<Line> lines(Collection<UUID> fightIds, boolean all, int max) {
        // seq + 0: by seq alone the database may walk every campaign's lines in order until it has enough of these
        return jdbc.query("select l.fight_id, l.at, l.round, l.text, l.gm_only from fight_log_line l"
                        + " where l.fight_id = any (?) and (? or not l.gm_only) order by l.seq + 0 limit ?",
                (rs, _) -> new Line(rs.getObject(1, UUID.class), new CombatLogLine(instant(rs, 2), rs.getInt(3),
                        rs.getString(4), rs.getBoolean(5))), fightIds.toArray(UUID[]::new), all, max);
    }

    /**
     * Deletes the campaign's fights with these ids, as at {@code now}, with their lines: put back by {@link #restore}
     * with the same time, until {@link #purge}. Gives how many.
     */
    public int delete(UUID sessionId, Collection<UUID> fightIds, Instant now) {
        int[] counts = own.execute(_ -> jdbc.batchUpdate("update fight set deleted_at = ?"
                        + " where id = ? and session_id = ? and deleted_at is null",
                fightIds.stream().map(id -> new Object[]{time(now), id, sessionId}).toList()));
        return counts == null ? 0 : Arrays.stream(counts).sum();
    }

    /** Puts back the campaign's fights deleted at {@code deletedAt}. Gives how many. */
    public int restore(UUID sessionId, Instant deletedAt) {
        return own.execute(_ -> jdbc.update("update fight set deleted_at = null where session_id = ? and deleted_at = ?",
                sessionId, time(deletedAt)));
    }

    /** Removes for good the fights started before {@code startedBefore} and those deleted before {@code deletedBefore}. */
    public int purge(Instant startedBefore, Instant deletedBefore) {
        return own.execute(_ -> jdbc.update("delete from fight where started_at < ? or deleted_at < ?",
                time(startedBefore), time(deletedBefore)));
    }

    private static @NonNull CombatLogLine line(ResultSet rs) throws SQLException {
        return new CombatLogLine(instant(rs, 1), rs.getInt(2), rs.getString(3), rs.getBoolean(4));
    }

    private static @Nullable Instant instant(ResultSet rs, int column) throws SQLException {
        OffsetDateTime value = rs.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant();
    }

    private static String cut(String text) {
        return text.length() <= MAX_TEXT ? text : text.substring(0, MAX_TEXT - 1) + "…";
    }
}
