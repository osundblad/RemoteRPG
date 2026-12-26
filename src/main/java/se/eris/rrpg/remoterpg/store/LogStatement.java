package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.Nullable;

import java.util.List;
import java.util.UUID;

/**
 * The statements that add to a campaign's logs and are sent with its next save (see {@link PlayState#later}): all of
 * them, as only these are put back from a file of what could not be written (see {@link Unwritten}).
 */
public enum LogStatement {
    ROLL("insert into dice_roll (id, session_id, at, participant_id, hidden, roll)"
            + " values (?, ?, ?, ?, ?, cast(? as jsonb)) on conflict (id) do nothing", 1),
    ROLL_SHOWN("update dice_roll set hidden = ?, roll = cast(? as jsonb)"
            + " where id in (?, ?) and session_id = ? and at = ? and participant_id is not distinct from ?", 4),
    FIGHT("insert into fight (id, session_id, map_id, started_at) values (?, ?, ?, ?)", 1),
    FIGHT_LINE("insert into fight_log_line (fight_id, at, round, text, gm_only) values (?, ?, ?, ?, ?)", null),
    FIGHT_OVER("update fight set ended_at = ? where id = ? and session_id = ? and ended_at is null", 2),
    FIGHTS_OF_MAP_OVER("update fight set ended_at = ? where session_id = ? and map_id = ? and ended_at is null", 1),
    /**
     * These two change the campaign's Discord channel as it was when a message was posted: another webhook connected
     * since has its own row. Without the webhook's token, as what waits may end up in a file.
     */
    DISCORD_POSTED("update discord_link set last_posted_at = ?"
            + " where session_id = ? and webhook_id = ? and connected_at <= ?", 1),
    DISCORD_FAILED("update discord_link set last_failed_at = ?, last_failure = ?"
            + " where session_id = ? and webhook_id = ? and connected_at <= ?", 2);

    private final String sql;
    /** Which of its values is the campaign's id, from 0; null for one that only names a fight. */
    private final @Nullable Integer campaignAt;

    LogStatement(String sql, @Nullable Integer campaignAt) {
        this.sql = sql;
        this.campaignAt = campaignAt;
    }

    /** The statement, with a mark for each value. */
    public String sql() {
        return sql;
    }

    /** Whether the statement with these values is one of the campaign's, as far as they say. */
    boolean isOf(UUID campaign, List<@Nullable Object> values) {
        return campaignAt == null || campaignAt < values.size() && campaign.equals(values.get(campaignAt));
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
