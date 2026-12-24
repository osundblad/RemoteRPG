package se.eris.rrpg.remoterpg.repository;

import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.dto.RollDto;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.ObjectReader;
import tools.jackson.databind.json.JsonMapper;

import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * The campaigns' dice logs as the database keeps them (table dice_roll), for a year: what outlives a restart and what
 * the past sessions are read from. Not play state: each change is a transaction of its own, whatever the caller is in
 * (a read-only one, or one that has already committed), so a roll is kept as soon as it is made.
 */
@Repository
public class DiceRollLogRepository {

    /** The largest roll read back, in bytes as stored, for those made before rolls were limited. */
    private static final int MAX_STORED = 500_000;
    /** How many rolls of a past session are read at a time. */
    private static final int FETCHED = 5;

    private final JdbcTemplate jdbc;
    private final JsonMapper json;
    /**
     * Reads a kept roll: a false the JSON leaves out (as a rolled part's {@code formula}) is read as false, not
     * refused as a missing value.
     */
    private final ObjectReader rollReader;
    private final TransactionTemplate own;

    public DiceRollLogRepository(JdbcTemplate jdbc, JsonMapper json, PlatformTransactionManager transactions) {
        this.jdbc = jdbc;
        this.json = json;
        this.rollReader = json.readerFor(RollDto.class).without(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES);
        this.own = new TransactionTemplate(transactions);
        this.own.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    /**
     * When, by whom, whether hidden and whether the GM's own (see {@link RollDto#gmsOwn}): what a past session's rolls
     * are counted by, without the dice.
     */
    public record Mark(Instant at, UUID participantId, boolean hidden, boolean gmsOwn) {
    }

    /** Keeps a roll; a roll in the player view is not kept (only the GMs ever saw it). */
    public void insert(UUID sessionId, RollDto roll) {
        if (roll.preview()) {
            return;
        }
        own.executeWithoutResult(_ -> jdbc.update("insert into dice_roll (id, session_id, at, participant_id, hidden, roll)"
                + " values (?, ?, ?, ?, ?, cast(? as jsonb)) on conflict (id) do nothing", roll.id(), sessionId,
                time(roll.at()), roll.participantId(), roll.hidden(), json.writeValueAsString(roll)));
    }

    /** A hidden roll the GM showed to everybody is kept as it is now. */
    public void update(UUID sessionId, RollDto roll) {
        own.executeWithoutResult(_ -> jdbc.update("update dice_roll set hidden = ?, roll = cast(? as jsonb)"
                + " where id = ? and session_id = ?", roll.hidden(), json.writeValueAsString(roll), roll.id(), sessionId));
    }

    /**
     * The campaign's latest rolls, at most {@code max}, oldest first; not those deleted. Fewer when their JSON takes
     * more than {@code maxBytes} together, but always the last one.
     */
    public List<RollDto> latest(UUID sessionId, int max, long maxBytes) {
        List<RollDto> rolls = new ArrayList<>(jdbc.query("select roll from (select roll, at, id,"
                        + " sum(octet_length(roll::text)) over (order by at desc, id desc) as bytes,"
                        + " row_number() over (order by at desc, id desc) as place"
                        + " from (select roll, at, id from dice_roll where session_id = ? and deleted_at is null"
                        + " and pg_column_size(roll) <= " + MAX_STORED
                        + " order by at desc, id desc limit ?) as newest) as sized"
                        + " where bytes <= ? or place = 1 order by at desc, id desc",
                (rs, _) -> read(rs.getString(1)), sessionId, max, maxBytes));
        Collections.reverse(rolls);
        return rolls;
    }

    /**
     * The campaign's rolls from {@code from} up to {@code to}, oldest first; not those deleted, and with a
     * {@code player} not those hidden from them. Each participant's take at most {@code maxEach} bytes of JSON, and all
     * together {@code maxAll}: what comes after is left out.
     */
    public List<RollDto> between(UUID sessionId, Instant from, Instant to, @Nullable UUID player, long maxEach,
                                 long maxAll) {
        // The sizes as stored (maybe packed) are had without reading the rolls, which are then read a few at a time
        return jdbc.query(connection -> {
            PreparedStatement rows = connection.prepareStatement("select participant_id, roll from (select"
                    + " participant_id, roll, at, id, sum(pg_column_size(roll)) over (partition by participant_id"
                    + " order by at, id) as stored from dice_roll where session_id = ? and deleted_at is null"
                    + " and at >= ? and at < ? and pg_column_size(roll) <= " + MAX_STORED
                    + " and (cast(? as uuid) is null or not hidden or participant_id = ?)) as sized"
                    + " where stored <= ? order by at, id");
            rows.setObject(1, sessionId);
            rows.setObject(2, time(from));
            rows.setObject(3, time(to));
            rows.setObject(4, player);
            rows.setObject(5, player);
            rows.setLong(6, maxEach);
            rows.setFetchSize(FETCHED);
            return rows;
        }, (ResultSet rs) -> {
            List<RollDto> rolls = new ArrayList<>();
            Map<UUID, Long> taken = new HashMap<>();
            long all = 0;
            while (rs.next()) {
                UUID participant = rs.getObject(1, UUID.class);
                String roll = rs.getString(2);
                long its = taken.getOrDefault(participant, 0L) + roll.length();
                if (its > maxEach) {
                    continue;
                }
                all += roll.length();
                if (all > maxAll) {
                    break;
                }
                taken.put(participant, its);
                rolls.add(read(roll));
            }
            return rolls;
        });
    }

    /** When the campaign's rolls since {@code since} were made, by whom and whether hidden, oldest first. */
    public List<Mark> marks(UUID sessionId, Instant since) {
        return jdbc.query("select at, participant_id, hidden, hidden and roll ->> 'note' is null"
                        + " and jsonb_typeof(roll -> 'pcs') = 'array' and roll -> 'pcs' <> '[]'::jsonb from dice_roll"
                        + " where session_id = ? and deleted_at is null and at >= ? order by at",
                (rs, _) -> new Mark(rs.getObject(1, OffsetDateTime.class).toInstant(), rs.getObject(2, UUID.class),
                        rs.getBoolean(3), rs.getBoolean(4)), sessionId, time(since));
    }

    /**
     * Deletes the campaign's rolls from {@code from} up to {@code to}, as at {@code now}: they are put
     * back by {@link #restore} with the same time, until {@link #purge} removes them for good. Gives how many.
     */
    public int delete(UUID sessionId, Instant from, Instant to, Instant now) {
        return own.execute(_ -> jdbc.update("update dice_roll set deleted_at = ?"
                + " where session_id = ? and deleted_at is null and at >= ? and at < ?", time(now), sessionId,
                time(from), time(to)));
    }

    /** Puts back the campaign's rolls deleted at {@code deletedAt}. Gives how many. */
    public int restore(UUID sessionId, Instant deletedAt) {
        return own.execute(_ -> jdbc.update("update dice_roll set deleted_at = null where session_id = ? and deleted_at = ?",
                sessionId, time(deletedAt)));
    }

    /** Removes for good the rolls made before {@code madeBefore} and those deleted before {@code deletedBefore}. */
    public int purge(Instant madeBefore, Instant deletedBefore) {
        return own.execute(_ -> jdbc.update("delete from dice_roll where at < ? or deleted_at < ?", time(madeBefore),
                time(deletedBefore)));
    }

    private RollDto read(String roll) {
        return rollReader.readValue(roll);
    }

    /** An instant as Postgres takes it, to the microsecond it keeps. */
    static OffsetDateTime time(Instant at) {
        return OffsetDateTime.ofInstant(at.truncatedTo(ChronoUnit.MICROS), ZoneOffset.UTC);
    }
}
