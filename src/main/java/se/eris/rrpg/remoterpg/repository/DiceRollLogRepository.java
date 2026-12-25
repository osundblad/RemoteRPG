package se.eris.rrpg.remoterpg.repository;

import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.store.PlayState;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.ObjectReader;
import tools.jackson.databind.json.JsonMapper;

import java.nio.ByteBuffer;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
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
 * the past sessions are read from. Not play state, but written with it: a roll, and a roll shown, is sent with the
 * campaign's next save ({@link PlayState#later}), whatever becomes of the transaction the caller is in, so that
 * rolling sends the database nothing. Who reads the rolls in the database, or deletes some, has those that wait sent
 * first; deleting, putting back and removing for good are each a transaction of their own.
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
    private final PlayState state;

    public DiceRollLogRepository(JdbcTemplate jdbc, JsonMapper json, PlatformTransactionManager transactions,
                                 PlayState state) {
        this.jdbc = jdbc;
        this.state = state;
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
        state.laterRoll(sessionId, "insert into dice_roll (id, session_id, at, participant_id, hidden, roll)"
                + " values (?, ?, ?, ?, ?, cast(? as jsonb)) on conflict (id) do nothing",
                key(sessionId, roll.id()), sessionId, time(roll.at()), roll.participantId(), roll.hidden(),
                json.writeValueAsString(roll));
    }

    /**
     * A hidden roll the GM showed to everybody is kept as it is now. It is told by when and by whom it was made too:
     * its id is the client's, who may have chosen another roll's key, or the id of one the campaign had long ago.
     */
    public void update(UUID sessionId, RollDto roll) {
        state.laterRoll(sessionId, "update dice_roll set hidden = ?, roll = cast(? as jsonb)"
                + " where id in (?, ?) and session_id = ? and at = ? and participant_id is not distinct from ?",
                roll.hidden(), json.writeValueAsString(roll), key(sessionId, roll.id()), roll.id(), sessionId,
                time(roll.at()), roll.participantId());
    }

    /**
     * The key of a roll's row: the campaign's own, worked out from the campaign and the roll's id, which the client may
     * have chosen, so that no roll has the key of another campaign's. Rolls kept before this have their id as the key.
     */
    static UUID key(UUID sessionId, UUID rollId) {
        ByteBuffer ids = ByteBuffer.allocate(4 * Long.BYTES)
                .putLong(sessionId.getMostSignificantBits()).putLong(sessionId.getLeastSignificantBits())
                .putLong(rollId.getMostSignificantBits()).putLong(rollId.getLeastSignificantBits());
        ByteBuffer hash;
        try {
            hash = ByteBuffer.wrap(MessageDigest.getInstance("SHA-256").digest(ids.array()));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("Every Java has SHA-256", e);
        }
        // Marked as a UUID made in a way of one's own (version 8)
        return new UUID(hash.getLong() & ~0xF000L | 0x8000L, hash.getLong() & ~(0b11L << 62) | 0b10L << 62);
    }

    /**
     * The latest of a campaign's rolls in the database, oldest first; not the {@code whole} log when some that wait to
     * be written, or what was changed of one, could not be sent before.
     */
    public record Latest(List<RollDto> rolls, boolean whole) {
    }

    /**
     * The campaign's latest rolls, at most {@code max}; not those deleted. Fewer when their JSON takes more than
     * {@code maxBytes} together, but always the last one.
     */
    public Latest latest(UUID sessionId, int max, long maxBytes) {
        boolean whole = state.sendLogs(sessionId);
        List<RollDto> rolls = new ArrayList<>(jdbc.query("select roll from (select roll, at, id,"
                        + " sum(octet_length(roll::text)) over (order by at desc, id desc) as bytes,"
                        + " row_number() over (order by at desc, id desc) as place"
                        + " from (select roll, at, id from dice_roll where session_id = ? and deleted_at is null"
                        + " and pg_column_size(roll) <= " + MAX_STORED
                        + " order by at desc, id desc limit ?) as newest) as sized"
                        + " where bytes <= ? or place = 1 order by at desc, id desc",
                (rs, _) -> read(rs.getString(1)), sessionId, max, maxBytes));
        Collections.reverse(rolls);
        return new Latest(rolls, whole);
    }

    /**
     * The campaign's rolls from {@code from} up to {@code to}, oldest first; not those deleted, and with a
     * {@code player} not those hidden from them. Each participant's take at most {@code maxEach} bytes of JSON, and all
     * together {@code maxAll}: what comes after is left out.
     */
    public List<RollDto> between(UUID sessionId, Instant from, Instant to, @Nullable UUID player, long maxEach,
                                 long maxAll) {
        state.sendLogs(sessionId);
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
        state.sendLogs(sessionId);
        return jdbc.query("select at, participant_id, hidden, hidden and roll ->> 'note' is null"
                        + " and jsonb_typeof(roll -> 'pcs') = 'array' and roll -> 'pcs' <> '[]'::jsonb from dice_roll"
                        + " where session_id = ? and deleted_at is null and at >= ? order by at",
                (rs, _) -> new Mark(rs.getObject(1, OffsetDateTime.class).toInstant(), rs.getObject(2, UUID.class),
                        rs.getBoolean(3), rs.getBoolean(4)), sessionId, time(since));
    }

    /**
     * Deletes the campaign's rolls from {@code from} up to {@code to}, as at {@code now}: they are put
     * back by {@link #restore} with the same time, until {@link #purge} removes them for good. Gives how many. The caller
     * has had all of the logs sent first ({@link PlayState#sendAllLogs}).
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

    /** Whether some of the campaign's rolls wait to be written: read back now, its log could be without them. */
    public boolean waits(UUID sessionId) {
        return state.logsWait(sessionId);
    }

    private RollDto read(String roll) {
        return rollReader.readValue(roll);
    }

    /** An instant as Postgres takes it, to the microsecond it keeps. */
    static OffsetDateTime time(Instant at) {
        return OffsetDateTime.ofInstant(at.truncatedTo(ChronoUnit.MICROS), ZoneOffset.UTC);
    }
}
