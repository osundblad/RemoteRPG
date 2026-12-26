package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.Nullable;

/**
 * The statements that add to a campaign's logs and are sent with its next save (see {@link PlayState#later}): all of
 * them, as only these are put back from a file of what could not be written (see {@link Unwritten}).
 */
public enum LogStatement {
    ROLL("insert into dice_roll (id, session_id, at, participant_id, hidden, roll)"
            + " values (?, ?, ?, ?, ?, cast(? as jsonb)) on conflict (id) do nothing"),
    ROLL_SHOWN("update dice_roll set hidden = ?, roll = cast(? as jsonb)"
            + " where id in (?, ?) and session_id = ? and at = ? and participant_id is not distinct from ?"),
    FIGHT("insert into fight (id, session_id, map_id, started_at) values (?, ?, ?, ?)"),
    FIGHT_LINE("insert into fight_log_line (fight_id, at, round, text, gm_only) values (?, ?, ?, ?, ?)"),
    FIGHT_OVER("update fight set ended_at = ? where id = ? and session_id = ? and ended_at is null"),
    FIGHTS_OF_MAP_OVER("update fight set ended_at = ? where session_id = ? and map_id = ? and ended_at is null"),
    /**
     * These two change the campaign's Discord channel as it was when a message was posted: another webhook connected
     * since has its own row. Without the webhook's token, as what waits may end up in a file.
     */
    DISCORD_POSTED("update discord_link set last_posted_at = ?"
            + " where session_id = ? and webhook_id = ? and connected_at <= ?"),
    DISCORD_FAILED("update discord_link set last_failed_at = ?, last_failure = ?"
            + " where session_id = ? and webhook_id = ? and connected_at <= ?");

    private final String sql;

    LogStatement(String sql) {
        this.sql = sql;
    }

    /** The statement, with a mark for each value. */
    public String sql() {
        return sql;
    }

    /** The one with this SQL; null when none has it. */
    static @Nullable LogStatement of(String sql) {
        for (LogStatement statement : values()) {
            if (statement.sql.equals(sql)) {
                return statement;
            }
        }
        return null;
    }
}
