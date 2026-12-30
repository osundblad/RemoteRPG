package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.BrokerMessageRecorder;
import se.eris.rrpg.remoterpg.TestCampaign;
import se.eris.rrpg.remoterpg.TestTags;
import se.eris.rrpg.remoterpg.domain.PlannedSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.AddHandoutCommand;
import se.eris.rrpg.remoterpg.store.StoreProbe;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CombatLogLine;
import se.eris.rrpg.remoterpg.dto.DeleteLogRequest;
import se.eris.rrpg.remoterpg.dto.DeletedLogDto;
import se.eris.rrpg.remoterpg.dto.HandoutDto;
import se.eris.rrpg.remoterpg.dto.HomeRecapDto;
import se.eris.rrpg.remoterpg.dto.OpenHandoutCommand;
import se.eris.rrpg.remoterpg.dto.PastSessionDto;
import se.eris.rrpg.remoterpg.dto.PastSessionLogDto;
import se.eris.rrpg.remoterpg.dto.RestoreLogRequest;
import se.eris.rrpg.remoterpg.dto.RollCommand;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.UpdateHandoutCommand;
import se.eris.rrpg.remoterpg.repository.DiceRollLogRepository;
import se.eris.rrpg.remoterpg.repository.FightLogRepository;
import se.eris.rrpg.remoterpg.repository.PlannedSessionRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * Logs that last: every roll and fight is kept for a year (not the rolls made in the player view), outlives a restart,
 * and is read back in the campaign's past sessions by everybody as they may see it. The GM deletes a past session's
 * log, puts it back with Undo for a while, and writes recaps of past sessions.
 */
@Tag(TestTags.SLOW)
@ApplicationTest
class PastSessionsTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    DiceRolls dice;
    @Autowired
    DiceRollLogRepository rollLog;
    @Autowired
    FightLogRepository fightLog;
    @Autowired
    FightLog fights;
    @Autowired
    PastSessions pastSessions;
    @Autowired
    PlannedSessionRepository planned;
    @Autowired
    HandoutCommands handouts;
    @Autowired
    PlayState state;
    @Autowired
    SessionSchedule schedule;
    @Autowired
    BrokerMessageRecorder broker;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    PlatformTransactionManager transactions;

    UUID sessionId;
    UUID mapId;
    ParticipantPrincipal gm;
    ParticipantPrincipal alice;
    ParticipantPrincipal bob;
    Instant now;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Past sessions", "Alice");
        sessionId = campaign.sessionId();
        mapId = campaign.mapId();
        gm = campaign.gm();
        alice = campaign.player();
        bob = campaign.join(members, "Bob");
        now = Instant.now().truncatedTo(ChronoUnit.MICROS);
    }

    private RollDto roll(ParticipantPrincipal who, String notation, boolean hidden) {
        return dice.roll(who, sessionId, new RollCommand(notation, hidden, null, null, null, null, null));
    }

    /** A roll kept from earlier, made {@code ago} before now. */
    private RollDto rolled(ParticipantPrincipal who, Duration ago, boolean hidden) {
        RollDto roll = new RollDto(UUID.randomUUID(), who.participantId(), "Someone", "d20", List.of(), hidden,
                now.minus(ago), List.of(), false, null);
        rollLog.insert(sessionId, roll);
        return roll;
    }

    private static CombatLogLine line(Instant at, int round, String text, boolean gmOnly) {
        return new CombatLogLine(at, round, text, gmOnly);
    }

    private static Duration hours(double hours) {
        return Duration.ofMinutes(Math.round(hours * 60));
    }

    @Nested
    class Kept {

        @Test
        void onlyAsMuchIsReadBackAsThereIsRoomFor() {
            RollDto first = rolled(alice, hours(3), false);
            RollDto second = rolled(alice, hours(2), false);
            RollDto last = rolled(alice, hours(1), false);
            long room = 600; // for two of the three, each some 250 bytes of JSON

            assertThat(rollLog.latest(sessionId, 200, room).rolls()).containsExactly(second, last);
            assertThat(rollLog.latest(sessionId, 200, 1).rolls()).containsExactly(last);
            assertThat(rollLog.latest(sessionId, 1, room).rolls()).containsExactly(last);
            assertThat(rollLog.latest(sessionId, 200, 1_000_000).rolls()).containsExactly(first, second, last);

            Instant from = now.minus(hours(4));
            RollDto bobs = rolled(bob, hours(0.5), true);
            assertThat(rollLog.between(sessionId, from, now, null, room, 1_000_000))
                    .containsExactly(first, second, bobs);
            assertThat(rollLog.between(sessionId, from, now, null, room, room)).containsExactly(first, second);
            assertThat(rollLog.between(sessionId, from, now, null, 1_000_000, 1_000_000))
                    .containsExactly(first, second, last, bobs);
            assertThat(rollLog.between(sessionId, from, now, alice.participantId(), 1_000_000, 1_000_000))
                    .containsExactly(first, second, last);
            assertThat(rollLog.between(sessionId, from, now, bob.participantId(), 1_000_000, 1_000_000))
                    .containsExactly(first, second, last, bobs);
        }

        @Test
        void rollsAreKept_andReadBackAfterARestart_asTheyWere() {
            RollDto shown = roll(alice, "2d6", false);
            RollDto secret = roll(alice, "d20", true);

            dice.forget(sessionId); // as after a restart

            assertThat(dice.visibleTo(gm, sessionId, false)).containsExactly(shown, secret);
            assertThat(dice.visibleTo(alice, sessionId, false)).containsExactly(shown, secret);
            assertThat(dice.visibleTo(bob, sessionId, false)).containsExactly(shown);
        }

        @Test
        void aRollInThePlayerViewIsNotKept() {
            RollDto tried = dice.roll(gm, sessionId, new RollCommand("d6", false, null, null, true, null, null));
            assertThat(tried.preview()).isTrue();

            dice.forget(sessionId);

            assertThat(dice.visibleTo(gm, sessionId, false)).isEmpty();
            assertThat(pastSessions.list(gm, sessionId)).isEmpty();
        }

        @Test
        void aRevealedRollIsKeptRevealed() {
            RollDto secret = roll(gm, "d100", true);
            dice.reveal(gm, sessionId, secret.id());

            dice.forget(sessionId);

            assertThat(dice.visibleTo(bob, sessionId, false)).singleElement()
                    .satisfies(r -> assertThat(r.hidden()).isFalse());
        }

        @Test
        void theBoardShowsTheLatestRolls_olderOnesAreInThePastSessions() {
            for (int i = 0; i < DiceRolls.MAX_LOG + 3; i++) {
                rolled(alice, Duration.ofDays(3).minusMinutes(i), false);
            }

            dice.forget(sessionId);

            assertThat(dice.visibleTo(bob, sessionId, false)).hasSize(DiceRolls.MAX_LOG);
            assertThat(pastSessions.list(bob, sessionId)).singleElement()
                    .satisfies(s -> assertThat(s.rolls()).isEqualTo(DiceRolls.MAX_LOG + 3));
        }

        @Test
        void aFightTheLogNeverSawStartIsKeptFromItsNextLine() {
            UUID map = UUID.randomUUID();
            Instant at = now.minus(hours(1));

            fights.add(sessionId, map, List.of(line(at, 3, "Round 3", false)), false);

            assertThat(fightLog.going(sessionId, map).fight()).isPresent();
            assertThat(new FightLog(fightLog).lines(sessionId, map, false)).extracting(CombatLogLine::text)
                    .containsExactly("Round 3");
            fights.end(sessionId, map, now);
            assertThat(fightLog.going(sessionId, map).fight()).isEmpty();
            assertThat(new FightLog(fightLog).lines(sessionId, map, true)).isEmpty();
        }

        @Test
        void aFightStartingOnAMapEndsOneThatNeverEndedThere() {
            UUID map = UUID.randomUUID();
            fights.start(sessionId, map, now.minus(hours(3)));

            fights.start(sessionId, map, now.minus(hours(1)));

            assertThat(fightLog.fights(sessionId, now.minus(hours(4)), null))
                    .extracting(FightLogRepository.Fight::endedAt)
                    .containsExactly(now.minus(hours(1)), null);
        }
    }

    @Nested
    class Listing {

        @Test
        void rollsFallIntoSessions_theLatestFirst_eachCountingWhatTheViewerMaySee() {
            rolled(alice, Duration.ofDays(2).plus(hours(3)), false);
            rolled(alice, Duration.ofDays(2).plus(hours(1)), true);
            rolled(gm, Duration.ofDays(2), false);
            rolled(gm, Duration.ofDays(9), true);
            roll(bob, "d6", false);

            List<PastSessionDto> forGm = pastSessions.list(gm, sessionId);
            assertThat(forGm).extracting(PastSessionDto::rolls).containsExactly(1, 3, 1);
            assertThat(forGm.get(1).firstAt()).isEqualTo(now.minus(Duration.ofDays(2).plus(hours(3))));
            assertThat(forGm.get(1).lastAt()).isEqualTo(now.minus(Duration.ofDays(2)));
            assertThat(forGm.get(1).planned()).isFalse();
            assertThat(pastSessions.list(alice, sessionId)).extracting(PastSessionDto::rolls).containsExactly(1, 3);
            assertThat(pastSessions.list(bob, sessionId)).extracting(PastSessionDto::rolls).containsExactly(1, 2);
        }

        @Test
        void aPlannedSessionIsListedByItsStartAndNote_withNothingRolledToo() {
            Instant start = now.minus(Duration.ofDays(7)).truncatedTo(ChronoUnit.HOURS);
            planned.saveAndFlush(new PlannedSession(sessionId, start, 180, "Europe/Stockholm", "The crypt",
                    start.minus(Duration.ofDays(3))));
            PlannedSession canceled = new PlannedSession(sessionId, start.minus(Duration.ofDays(7)), 180,
                    "Europe/Stockholm", null, start.minus(Duration.ofDays(10)));
            canceled.cancel(start.minus(Duration.ofDays(9)));
            planned.saveAndFlush(canceled);
            planned.saveAndFlush(new PlannedSession(sessionId, now.plus(Duration.ofDays(7)), 180, "Europe/Stockholm",
                    null, now));

            assertThat(pastSessions.list(bob, sessionId)).singleElement().satisfies(s -> {
                assertThat(s.planned()).isTrue();
                assertThat(s.start()).isEqualTo(start);
                assertThat(s.note()).isEqualTo("The crypt");
                assertThat(s.rolls()).isZero();
                assertThat(s.firstAt()).isNull();
                assertThat(s.from()).isEqualTo(start.minus(Duration.ofHours(2)));
                assertThat(s.to()).isEqualTo(start.plus(Duration.ofHours(5)));
            });
        }

        @Test
        void aPlayerDoesNotSeeAFightTheyGotNoLineOf() {
            UUID map = UUID.randomUUID();
            Instant at = now.minus(Duration.ofDays(1));
            fights.start(sessionId, map, at);
            fights.add(sessionId, map, List.of(line(at, 1, "Ghost's turn", true)), false);
            fights.end(sessionId, map, at.plusSeconds(60));

            assertThat(pastSessions.list(gm, sessionId)).singleElement()
                    .satisfies(s -> assertThat(s.fights()).isEqualTo(1));
            assertThat(pastSessions.list(bob, sessionId)).isEmpty();
        }

        @Test
        void onlyMembersSeeThePastSessions() {
            ParticipantPrincipal stranger = TestCampaign.create(sessions, snapshots, "Elsewhere").gm();

            refused(() -> pastSessions.list(stranger, sessionId), HttpStatus.FORBIDDEN, "");
        }
    }

    @Nested
    class Reading {

        @Test
        void aPastSessionsLogHasTheFirstLinesOfItsFights_theGmsNotCountedForAPlayer() {
            Instant start = now.minus(hours(2));
            fights.start(sessionId, mapId, start);
            fights.add(sessionId, mapId, List.of(line(start, 1, "Round 1", false)), false);
            // more than a campaign keeps at once now: from before that was limited, or of several days
            UUID fight = fightLog.going(sessionId, mapId).fight().orElseThrow();
            for (int i = 0; i < 10; i++) {
                fightLog.add(sessionId, fight, Collections.nCopies(PastSessions.MAX_FIGHT_LINES / 10,
                        line(start, 1, "Ghost", true)));
                fightLog.fights(sessionId, start, null); // sends them: so many do not wait together
            }
            fights.add(sessionId, mapId, List.of(line(start, 2, "Round 2", false)), false);
            fights.end(sessionId, mapId, start.plusSeconds(600));

            assertThat(pastSessions.log(gm, sessionId, start, now).fights().getFirst().lines())
                    .hasSize(PastSessions.MAX_FIGHT_LINES)
                    .first().extracting(PastSessionLogDto.Line::text).isEqualTo("Round 1");
            assertThat(pastSessions.log(alice, sessionId, start, now).fights().getFirst().lines())
                    .extracting(PastSessionLogDto.Line::text).containsExactly("Round 1", "Round 2");
        }

        @Test
        void theLatestFightsOfManyAreRead_theEarliestOfThemFirst() {
            manyFights(FightLogRepository.MAX_FIGHTS + 1);

            List<FightLogRepository.Fight> read = fightLog.fights(sessionId, now.minus(Duration.ofDays(1)), null);

            assertThat(read).hasSize(FightLogRepository.MAX_FIGHTS);
            assertThat(read.getFirst().startedAt()).isEqualTo(now.minusSeconds(FightLogRepository.MAX_FIGHTS));
            assertThat(read.getLast().startedAt()).isEqualTo(now.minusSeconds(1));
        }

        @Test
        void anEarlierPastSessionIsReadAndDeleted_howeverManyFightsCameLater() {
            Instant early = now.minus(Duration.ofDays(30));
            fights.start(sessionId, mapId, early);
            fights.add(sessionId, mapId, List.of(line(early, 1, "Round 1", false)), false);
            fights.end(sessionId, mapId, early.plusSeconds(600));
            manyFights(FightLogRepository.MAX_FIGHTS);
            Instant to = early.plus(hours(4));

            assertThat(pastSessions.log(gm, sessionId, early, to).fights()).hasSize(1);
            assertThat(pastSessions.log(alice, sessionId, early, to).fights()).hasSize(1);
            assertThat(pastSessions.delete(gm, sessionId, new DeleteLogRequest(early, to)).fights()).isEqualTo(1);
        }

        /** So many fights that ended, one started each second until now. */
        private void manyFights(int count) {
            new TransactionTemplate(transactions).executeWithoutResult(_ -> jdbc.update("insert into fight (id,"
                            + " session_id, map_id, started_at, ended_at) select gen_random_uuid(), ?, ?,"
                            + " ?::timestamptz - make_interval(secs => n), ?::timestamptz from generate_series(1, ?) n",
                    sessionId, mapId, now.toString(), now.toString(), count));
        }

        @Test
        void aPastSessionsLogHasItsRollsAndFightsAsTheViewerMaySeeThem() {
            Instant start = now.minus(Duration.ofDays(1));
            RollDto open = rolled(alice, Duration.ofDays(1).minus(hours(1)), false);
            RollDto alices = rolled(alice, Duration.ofDays(1).minus(hours(2)), true);
            fights.start(sessionId, mapId, start);
            fights.add(sessionId, mapId, List.of(line(start, 1, "Round 1", false),
                    line(start.plusSeconds(1), 1, "Ghost's turn", true)), false);
            fights.end(sessionId, mapId, start.plusSeconds(600));
            PastSessionDto session = pastSessions.list(gm, sessionId).getFirst();

            PastSessionLogDto forGm = pastSessions.log(gm, sessionId, session.from(), session.to());
            PastSessionLogDto forAlice = pastSessions.log(alice, sessionId, session.from(), session.to());
            PastSessionLogDto forBob = pastSessions.log(bob, sessionId, session.from(), session.to());

            assertThat(forGm.rolls()).containsExactly(open, alices);
            assertThat(forAlice.rolls()).containsExactly(open, alices);
            assertThat(forBob.rolls()).containsExactly(open);
            boolean shown = board(snapshots, bob, sessionId).maps().stream().anyMatch(m -> m.id().equals(mapId));
            assertThat(forGm.fights()).singleElement().satisfies(f -> {
                assertThat(f.mapName()).isNotNull();
                assertThat(f.mapShown()).isEqualTo(shown);
                assertThat(f.endedAt()).isEqualTo(start.plusSeconds(600));
                assertThat(f.lines()).extracting(PastSessionLogDto.Line::text)
                        .containsExactly("Round 1", "Ghost's turn");
                assertThat(f.lines()).extracting(PastSessionLogDto.Line::gmOnly).containsExactly(false, true);
            });
            assertThat(forBob.fights()).singleElement().satisfies(f -> {
                assertThat(f.mapName()).isEqualTo(shown ? forGm.fights().getFirst().mapName() : null);
                assertThat(f.lines()).extracting(PastSessionLogDto.Line::text).containsExactly("Round 1");
            });
        }

        /**
         * A fight begun on a map hidden from the players two hours before they were shown it, and gone on with for an
         * hour after it was hidden again.
         */
        @Test
        void aPlayersFightIsFromTheFirstLineTheyGotToTheLast() {
            Instant start = now.minus(Duration.ofDays(1));
            Instant first = start.plus(hours(2));
            Instant last = first.plusSeconds(90);
            fights.start(sessionId, mapId, start);
            fights.add(sessionId, mapId, List.of(line(start, 1, "Round 1", true), line(first, 2, "Round 2", false),
                    line(last, 3, "Round 3", false), line(last.plus(hours(1)), 4, "Round 4", true)), false);
            fights.end(sessionId, mapId, last.plus(hours(1)));

            PastSessionDto gms = pastSessions.list(gm, sessionId).getFirst();
            PastSessionDto bobs = pastSessions.list(bob, sessionId).getFirst();
            assertThat(gms.firstAt()).isEqualTo(start);
            assertThat(bobs.firstAt()).isEqualTo(first);
            assertThat(pastSessions.log(gm, sessionId, gms.from(), gms.to()).fights()).singleElement()
                    .extracting(PastSessionLogDto.Fight::startedAt, PastSessionLogDto.Fight::endedAt)
                    .containsExactly(start, last.plus(hours(1)));
            assertThat(pastSessions.log(bob, sessionId, bobs.from(), bobs.to()).fights()).singleElement()
                    .extracting(PastSessionLogDto.Fight::startedAt, PastSessionLogDto.Fight::endedAt)
                    .containsExactly(first, last);
            assertThat(pastSessions.log(bob, sessionId, start.minusSeconds(60), start.plusSeconds(60)).fights())
                    .isEmpty();
            assertThat(pastSessions.log(bob, sessionId, first, first.plusSeconds(1)).fights()).singleElement()
                    .satisfies(f -> assertThat(f.lines()).extracting(PastSessionLogDto.Line::text)
                            .containsExactly("Round 2", "Round 3"));
        }

        @Test
        void aFightGoingOnHasNoEndForThePlayers_whileTheySeeItsMap() {
            Instant start = now.minus(hours(1));
            UUID hidden = UUID.randomUUID();
            for (UUID map : List.of(mapId, hidden)) {
                fights.start(sessionId, map, start);
                fights.add(sessionId, map, List.of(line(start, 1, "Round 1", false)), false);
            }

            assertThat(pastSessions.log(bob, sessionId, start, now).fights())
                    .extracting(PastSessionLogDto.Fight::mapShown, PastSessionLogDto.Fight::endedAt)
                    .containsExactlyInAnyOrder(tuple(true, null), tuple(false, start));
            assertThat(pastSessions.log(gm, sessionId, start, now).fights())
                    .extracting(PastSessionLogDto.Fight::endedAt).containsOnlyNulls();
        }

        @Test
        void aFightOnAMapThatIsGoneIsNamedForNobody() {
            UUID gone = UUID.randomUUID();
            Instant at = now.minus(hours(5));
            fights.start(sessionId, gone, at);
            fights.add(sessionId, gone, List.of(line(at, 1, "Round 1", false)), false);

            PastSessionDto session = pastSessions.list(gm, sessionId).getFirst();

            assertThat(pastSessions.log(gm, sessionId, session.from(), session.to()).fights()).singleElement()
                    .satisfies(f -> {
                        assertThat(f.mapName()).isNull();
                        assertThat(f.mapShown()).isFalse();
                    });
        }

        @Test
        void aLogIsAskedForByATimeSpan() {
            refused(() -> pastSessions.log(gm, sessionId, now, now), HttpStatus.BAD_REQUEST, "time span");
            refused(() -> pastSessions.log(gm, sessionId, null, now), HttpStatus.BAD_REQUEST, "time span");
            Instant latest = Instant.parse("9999-12-31T00:00:00Z");
            for (ParticipantPrincipal viewer : List.of(gm, alice)) {
                assertThat(pastSessions.log(viewer, sessionId, Instant.EPOCH, latest).fights()).isEmpty();
                refused(() -> pastSessions.log(viewer, sessionId, now, latest.plusMillis(1)), HttpStatus.BAD_REQUEST,
                        "from 1970 to 9999");
                refused(() -> pastSessions.log(viewer, sessionId, Instant.MIN, now), HttpStatus.BAD_REQUEST,
                        "from 1970 to 9999");
            }
        }
    }

    @Nested
    class Deleting {

        @Test
        void theGmDeletesAPastSessionsLog_andUndoPutsItBack() {
            RollDto old = rolled(alice, Duration.ofDays(2), false);
            UUID map = UUID.randomUUID();
            fights.start(sessionId, map, now.minus(Duration.ofDays(2)));
            fights.end(sessionId, map, now.minus(Duration.ofDays(2)).plusSeconds(60));
            RollDto today = roll(alice, "d6", false);
            PastSessionDto past = pastSessions.list(gm, sessionId).get(1);

            DeletedLogDto deleted;
            try (BrokerMessageRecorder.Watch players = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
                deleted = pastSessions.delete(gm, sessionId, new DeleteLogRequest(past.from(), past.to()));
                assertThat(players.payloads()).anySatisfy(p -> assertThat(p).contains("LOGS_CHANGED"));
            }

            assertThat(deleted.rolls()).isEqualTo(1);
            assertThat(deleted.fights()).isEqualTo(1);
            assertThat(pastSessions.list(gm, sessionId)).singleElement()
                    .satisfies(s -> assertThat(s.rolls()).isEqualTo(1));
            assertThat(dice.visibleTo(bob, sessionId, false)).containsExactly(today);

            pastSessions.restore(gm, sessionId, new RestoreLogRequest(deleted.deletedAt()));

            assertThat(pastSessions.list(gm, sessionId)).hasSize(2);
            assertThat(dice.visibleTo(bob, sessionId, false)).containsExactly(old, today);
            refused(() -> pastSessions.restore(gm, sessionId, new RestoreLogRequest(deleted.deletedAt())),
                    HttpStatus.NOT_FOUND, "too late");
        }

        @Test
        void onlyTheGmDeletesAndPutsBack() {
            rolled(alice, Duration.ofDays(2), false);
            PastSessionDto past = pastSessions.list(alice, sessionId).getFirst();

            refused(() -> pastSessions.delete(alice, sessionId, new DeleteLogRequest(past.from(), past.to())),
                    HttpStatus.FORBIDDEN, "");
            refused(() -> pastSessions.restore(alice, sessionId, new RestoreLogRequest(now)), HttpStatus.FORBIDDEN,
                    "");
            assertThat(pastSessions.list(gm, sessionId)).hasSize(1);
        }

        @Test
        void aLogDeletedLongerAgoThanUndoKeepsItCannotBePutBack() {
            refused(() -> pastSessions.restore(gm, sessionId, new RestoreLogRequest(now.minus(Duration.ofHours(1)))),
                    HttpStatus.NOT_FOUND, "too late");
            refused(() -> pastSessions.restore(gm, sessionId, new RestoreLogRequest(Instant.MAX)),
                    HttpStatus.NOT_FOUND, "too late");
            refused(() -> pastSessions.restore(gm, sessionId, new RestoreLogRequest(null)), HttpStatus.NOT_FOUND,
                    "too late");
        }

        @Test
        void aRecapStaysWhenItsSessionsLogIsDeleted() {
            rolled(alice, Duration.ofDays(2), false);
            PastSessionDto past = pastSessions.list(gm, sessionId).getFirst();
            UUID recap = recap(past.start());

            pastSessions.delete(gm, sessionId, new DeleteLogRequest(past.from(), past.to()));

            assertThat(handouts.visibleTo(gm, sessionId, false)).extracting(h -> h.id()).contains(recap);
        }
    }

    @Nested
    class Purging {

        @Test
        void rollsAndFightsOlderThanAYearGo_andThoseDeletedLongerAgoThanUndoKeeps() {
            rolled(alice, Duration.ofDays(366), false);
            RollDto recent = rolled(alice, Duration.ofDays(300), false);
            UUID oldMap = UUID.randomUUID();
            fights.start(sessionId, oldMap, now.minus(Duration.ofDays(366)));
            rolled(bob, Duration.ofDays(30), false);
            PastSessionDto month = pastSessions.list(gm, sessionId).getFirst();
            DeletedLogDto deleted = pastSessions.delete(gm, sessionId, new DeleteLogRequest(month.from(), month.to()));

            pastSessions.purge(now.plus(Duration.ofMinutes(31)));

            assertThat(rollLog.between(sessionId, now.minus(Duration.ofDays(400)), now, null, 1_000_000,
                    1_000_000)).containsExactly(recent);
            assertThat(fightLog.fights(sessionId, now.minus(Duration.ofDays(400)), null)).isEmpty();
            refused(() -> pastSessions.restore(gm, sessionId, new RestoreLogRequest(deleted.deletedAt())),
                    HttpStatus.NOT_FOUND, "too late");
        }

        @Test
        void aLogDeletedAMomentAgoIsKeptForUndo() {
            rolled(bob, Duration.ofDays(30), false);
            PastSessionDto month = pastSessions.list(gm, sessionId).getFirst();
            DeletedLogDto deleted = pastSessions.delete(gm, sessionId, new DeleteLogRequest(month.from(), month.to()));

            pastSessions.purge(now.plus(Duration.ofMinutes(5)));
            pastSessions.restore(gm, sessionId, new RestoreLogRequest(deleted.deletedAt()));

            assertThat(pastSessions.list(gm, sessionId)).hasSize(1);
        }
    }

    @Nested
    class Recaps {

        @Test
        void aRecapIsMarkedOnItsSession_forPlayersOnceTheyMayReadIt() {
            rolled(alice, Duration.ofDays(2), false);
            PastSessionDto past = pastSessions.list(gm, sessionId).getFirst();

            UUID recap = recap(past.start());

            assertThat(pastSessions.list(gm, sessionId).getFirst().recapId()).isEqualTo(recap);
            assertThat(pastSessions.list(bob, sessionId).getFirst().recapId()).isNull();
            reveal(recap, "We found the crypt.");
            assertThat(pastSessions.list(bob, sessionId).getFirst().recapId()).isEqualTo(recap);
        }

        /** Two hours of the session are the GM's only, before the players' first roll of it. */
        @Test
        void aRecapIsDatedByWhatThePlayersSaw_andMarkedOnTheirSession() {
            rolled(gm, hours(50), true);
            RollDto first = rolled(alice, hours(48), false);
            Instant start = pastSessions.list(gm, sessionId).getFirst().start();
            assertThat(start).isBefore(first.at());

            UUID recap = recap(start);
            reveal(recap, "We found the crypt.");

            assertThat(handouts.visibleTo(bob, sessionId, false)).singleElement()
                    .satisfies(h -> assertThat(h.recapOf()).isEqualTo(first.at()));
            for (ParticipantPrincipal viewer : List.of(gm, bob)) {
                assertThat(pastSessions.list(viewer, sessionId)).singleElement()
                        .satisfies(s -> assertThat(s.recapId()).isEqualTo(recap));
            }
        }

        @Test
        void aRecapIsDatedByAFightsFirstLineThePlayersGot_orThePlannedStart() {
            Instant start = now.minus(hours(50));
            fights.start(sessionId, mapId, start);
            fights.add(sessionId, mapId, List.of(line(start, 1, "Round 1", true),
                    line(start.plusSeconds(600), 2, "Round 2", false)), false);
            assertThat(pastSessions.recapDate(sessionId, start)).isEqualTo(start.plusSeconds(600));
            UUID recap = recap(start);
            reveal(recap, "We found the crypt.");
            for (ParticipantPrincipal viewer : List.of(gm, bob)) {
                assertThat(pastSessions.list(viewer, sessionId)).singleElement()
                        .satisfies(s -> assertThat(s.recapId()).isEqualTo(recap));
            }

            Instant planning = start.minusSeconds(900);
            planned.saveAndFlush(new PlannedSession(sessionId, planning, 60, "Europe/Stockholm", null, planning));
            assertThat(pastSessions.recapDate(sessionId, planning)).isEqualTo(planning);
            assertThat(pastSessions.recapDate(sessionId, now)).isEqualTo(now); // no session then
        }

        /** A fight begun hidden, first seen six hours later, within the next session. */
        @Test
        void aRecapDatedAgainStaysOnItsSession() {
            Instant start = now.minus(hours(50));
            Instant seen = start.plus(hours(6));
            fights.start(sessionId, mapId, start);
            fights.add(sessionId, mapId, List.of(line(start, 1, "Round 1", true), line(seen, 2, "Round 2", false)), false);
            rolled(alice, hours(44.5), false);
            rolled(alice, hours(43.5), false);

            assertThat(pastSessions.recapDate(sessionId, start)).isEqualTo(seen);
            assertThat(pastSessions.recapDate(sessionId, seen)).isEqualTo(seen);
        }

        @Test
        void aRecapFromBeforeStillShowsOnThePlayersSession_whenDatedByItsHiddenStart() {
            rolled(gm, hours(50), true);
            UUID recap = recap(now.minus(hours(50))); // nothing of it seen yet
            reveal(recap, "We found the crypt.");
            RollDto first = rolled(alice, hours(48), false);

            assertThat(pastSessions.list(bob, sessionId)).singleElement()
                    .satisfies(s -> assertThat(s.recapId()).isEqualTo(recap));
            handouts.open(gm, sessionId, new OpenHandoutCommand(recap)); // shown again: dated by what they saw since
            assertThat(handouts.visibleTo(bob, sessionId, false)).singleElement()
                    .satisfies(h -> assertThat(h.recapOf()).isEqualTo(first.at()));
        }

        /** The GM's hidden roll is all there was of the session, and the recap keeps its time for the GM. */
        @Test
        void aRecapOfASessionThePlayersSawNothingOfIsDatedForThemByWhenItWasShown() {
            Instant start = rolled(gm, hours(50), true).at();
            UUID recap = recap(start);
            BoardEvent revealed = reveal(recap, "The GM planned the crypt.");
            Memberships.Member bobs = new Memberships.Member(bob.participantId(), sessionId, Role.PLAYER, null,
                    "Bob");

            HandoutDto theirs = handouts.visibleTo(bob, sessionId, false).getFirst();
            assertThat(theirs.recapOf()).isEqualTo(theirs.shownAt()).isNotEqualTo(start);
            assertThat(handouts.visibleTo(gm, sessionId, true).getFirst().recapOf()).isEqualTo(theirs.shownAt());
            HomeRecapDto home = schedule.of(bobs).recap();
            assertThat(home).isNotNull();
            assertThat(home.recapOf()).isEqualTo(home.shownAt());
            assertThat(revealed.privately()).isNotEmpty().allSatisfy(to -> assertThat(to.event().handout().recapOf())
                    .isEqualTo(theirs.shownAt()));
            BoardEvent opened = handouts.open(gm, sessionId, new OpenHandoutCommand(recap));
            assertThat(opened.privately()).isNotEmpty().allSatisfy(to -> assertThat(to.event().handout().recapOf())
                    .isEqualTo(opened.handout().shownAt()));
            assertThat(handouts.visibleTo(gm, sessionId, false).getFirst().recapOf()).isEqualTo(start);
            assertThat(pastSessions.list(gm, sessionId)).singleElement()
                    .satisfies(s -> assertThat(s.recapId()).isEqualTo(recap));
        }

        /** As one kept from before recaps were dated by what the players saw, which has the GM's start. */
        @Test
        void aRecapWithTheGmsStartIsDatedByWhatThePlayersSawWhenItIsRead() {
            Instant start = rolled(gm, hours(50), true).at();
            UUID recap = recap(start);
            reveal(recap, "We found the crypt.");
            RollDto first = rolled(alice, hours(48), false);
            Memberships.Member bobs = new Memberships.Member(bob.participantId(), sessionId, Role.PLAYER, null,
                    "Bob");

            assertThat(handouts.visibleTo(gm, sessionId, false).getFirst().recapOf()).isEqualTo(start);
            assertThat(handouts.visibleTo(bob, sessionId, false).getFirst().recapOf()).isEqualTo(first.at());
            HomeRecapDto home = schedule.of(bobs).recap();
            assertThat(home).isNotNull();
            assertThat(home.recapOf()).isEqualTo(first.at());
        }

        /** What a recap of the GM's session is named by: when the players had it, if they had any of it. */
        @Test
        void eachPastSessionSaysWhenThePlayersHadIt() {
            rolled(gm, hours(80), true);
            rolled(gm, hours(50), true);
            RollDto first = rolled(alice, hours(49), false);

            assertThat(pastSessions.list(gm, sessionId)).extracting(PastSessionDto::playersStart)
                    .containsExactly(first.at(), null);
            assertThat(pastSessions.list(bob, sessionId)).extracting(PastSessionDto::playersStart)
                    .containsExactly(first.at());
        }

        @Test
        void theHomePageLinksTheLatestRecap_untilTheNextSessionHasEnded() {
            rolled(alice, Duration.ofDays(2), false);
            UUID recap = recap(pastSessions.list(gm, sessionId).getFirst().start());
            Memberships.Member bobs = new Memberships.Member(bob.participantId(), sessionId, Role.PLAYER, null,
                    "Bob");
            assertThat(schedule.of(bobs).recap()).isNull();

            reveal(recap, "We found the crypt.");

            HomeRecapDto shown = schedule.of(bobs).recap();
            assertThat(shown).isNotNull();
            assertThat(shown.id()).isEqualTo(recap);
            assertThat(shown.title()).isEqualTo("Recap of the crypt");
            assertThat(shown.text()).isEqualTo("We found the crypt.");
            assertThat(shown.picture()).isFalse();
            StoreProbe.forget(state, sessionId); // read in the database then
            assertThat(schedule.of(bobs).recap()).isEqualTo(shown);
            planned.saveAndFlush(new PlannedSession(sessionId, Instant.now().plusSeconds(3600), 60,
                    "Europe/Stockholm", null, Instant.now()));
            assertThat(schedule.of(bobs).recap()).isNotNull();
            planned.saveAndFlush(new PlannedSession(sessionId, shown.shownAt().plusNanos(1000), 0,
                    "Europe/Stockholm", null, Instant.now()));
            assertThat(schedule.of(bobs).recap()).isNull();
        }
    }

    private UUID recap(Instant of) {
        return handouts.add(gm, sessionId, new AddHandoutCommand(UUID.randomUUID(), "Recap of the crypt", of, false))
                .handout().id();
    }

    private BoardEvent reveal(UUID handout, String text) {
        return handouts.update(gm, sessionId, new UpdateHandoutCommand(handout, "Recap of the crypt", text, "", null, true,
                true, List.of()));
    }
}
