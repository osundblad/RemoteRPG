package se.eris.rrpg.remoterpg.repository;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.dto.HomeRecapDto;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;

import static se.eris.rrpg.remoterpg.repository.DiceRollLogRepository.time;

/**
 * The recaps the home page links to, read straight from the database without reading the campaigns' play state into
 * memory. Handouts are written a while after they change (see {@code store.DelayedWrites}), so what waits of the
 * campaign is written first: a recap shown a moment ago is there.
 */
@Repository
public class HomeRecapRepository {

    private final JdbcTemplate jdbc;
    private final PlayState state;

    public HomeRecapRepository(JdbcTemplate jdbc, PlayState state) {
        this.jdbc = jdbc;
        this.state = state;
    }

    /**
     * The campaign's recap shown to the players last, since {@code since}, that the participant may read: a GM any
     * revealed one, a player one for every player or for them.
     */
    public Optional<HomeRecapDto> latestFor(UUID sessionId, UUID participantId, boolean gm, Instant since) {
        state.writeForReader(sessionId);
        return jdbc.query("select h.id, h.title, h.player_text, h.recap_of, h.shown_at, h.image_id is not null"
                        + " from handout h where h.session_id = ? and h.recap_of is not null and h.revealed"
                        + " and h.shown_at >= ? and (? or h.to_all or exists (select 1 from handout_player p"
                        + " where p.handout_id = h.id and p.participant_id = ?)) order by h.shown_at desc limit 1",
                (rs, _) -> new HomeRecapDto(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                        rs.getObject(4, OffsetDateTime.class).toInstant(),
                        rs.getObject(5, OffsetDateTime.class).toInstant(), rs.getBoolean(6)),
                sessionId, time(since), gm, participantId).stream().findFirst();
    }
}
