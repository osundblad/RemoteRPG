package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.BrokerMessageRecorder;
import se.eris.rrpg.remoterpg.FakeDiscord;
import se.eris.rrpg.remoterpg.TestCampaign;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.CalendarFeed;
import se.eris.rrpg.remoterpg.domain.DiscordOptions;
import se.eris.rrpg.remoterpg.domain.DiscordOptions.SessionReminders;
import se.eris.rrpg.remoterpg.domain.PlannedSession;
import se.eris.rrpg.remoterpg.dto.CalendarFeedDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.LoginScheduleDto;
import se.eris.rrpg.remoterpg.dto.PlanSessionRequest;
import se.eris.rrpg.remoterpg.dto.PlannedSessionDto;
import se.eris.rrpg.remoterpg.dto.ScheduleChangeDto;
import se.eris.rrpg.remoterpg.dto.ScheduleDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.CalendarFeedRepository;
import se.eris.rrpg.remoterpg.repository.PlannedSessionRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.QuickWaits.await;

/**
 * A campaign's planned sessions through the services, as the home page and the board ask for them: the GM plans, moves
 * and cancels them (posting it in Discord or not), the players say when they can't make one, everybody has them in
 * their calendar feed, and reminders are posted in Discord once each.
 */
@ApplicationTest
class SessionScheduleTests {

    /** Each reminder test plans far ahead of the others, a few days apart, so one's reminders never meet another's. */
    private static final AtomicInteger REMINDER_SLOT = new AtomicInteger();
    private static final String STOCKHOLM = "Europe/Stockholm";

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    Memberships memberships;
    @Autowired
    SessionSchedule schedule;
    @Autowired
    Limits limits;
    @Autowired
    CalendarFeeds feeds;
    @Autowired
    ScheduleReminders reminders;
    @Autowired
    CampaignDeletion deletion;
    @Autowired
    CampaignTrash trash;
    @Autowired
    CampaignDiscord discord;
    @Autowired
    FakeDiscord fake;
    @Autowired
    Users users;
    @Autowired
    PlannedSessionRepository planned;
    @Autowired
    CalendarFeedRepository feedRows;
    @Autowired
    AppUserRepository userRows;
    @Autowired
    UserAccess access;

    /** The member's feed, asked for by a request let in now. */
    private CalendarFeedDto feedAddress(Memberships.Member member) {
        return feeds.address(member, letInNowAs(member));
    }

    /** A new address for the member's feed, asked for by a request let in now. */
    private CalendarFeedDto feedRenew(Memberships.Member member) {
        return feeds.renew(member, letInNowAs(member));
    }

    /**
     * What a request let in now as the member was let in with: the sign-in as their user, or a campaign login of the
     * place as it is now (its user and their count).
     */
    private UserAccess.KeptWith letInNowAs(Memberships.Member member) {
        UUID user = member.userId() != null ? member.userId() : access.keptWithFor(member.participantId()).userId();
        return new UserAccess.KeptWith(user, letInNow(user));
    }

    /** The user's feed, asked for by a request let in now. */
    private CalendarFeedDto feedAddressOfUser(UUID user) {
        return feeds.addressOfUser(user, letInNow(user));
    }

    /** A new address for the user's feed, asked for by a request let in now. */
    private CalendarFeedDto feedRenewOfUser(UUID user) {
        return feeds.renewOfUser(user, letInNow(user));
    }

    /** How many times the user has been blocked, as a request let in now was let in with; 0 for a guest. */
    private int letInNow(UUID user) {
        return user == null ? 0 : userRows.findById(user).orElseThrow().getTimesBlocked();
    }
    @Autowired
    BrokerMessageRecorder broker;

    TestCampaign campaign;
    Memberships.Member gm;
    Memberships.Member alice;
    /** Next Friday at 18:00 UTC, give or take: a start well ahead, on the minute. */
    Instant friday;

    @BeforeEach
    void setUp() {
        campaign = TestCampaign.create(sessions, members, snapshots, "The Haunted Keep", "Alice");
        gm = member(campaign.gm());
        alice = member(campaign.player());
        friday = Instant.now().plus(Duration.ofDays(3)).truncatedTo(ChronoUnit.HOURS);
    }

    private Memberships.Member member(ParticipantPrincipal login) {
        return memberships.of(List.of(login), null, login.participantId());
    }

    private static PlanSessionRequest at(Instant start, String note, boolean post) {
        return new PlanSessionRequest(start, 180, STOCKHOLM, note, post);
    }

    private static ScheduleChangeDto done(CompletableFuture<ScheduleChangeDto> change) {
        try {
            return change.get(10, TimeUnit.SECONDS);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private PlannedSessionDto plan(Instant start) {
        return done(schedule.plan(gm, at(start, null, false))).schedule().sessions().stream()
                .filter(session -> session.startsAt().equals(start))
                .findFirst()
                .orElseThrow();
    }

    private static String refusal(Runnable call) {
        try {
            call.run();
        } catch (ResponseStatusException e) {
            return e.getReason();
        }
        throw new AssertionError("Not refused");
    }

    /** Connects a webhook of the fake Discord, with the reminders given. */
    private String connectDiscord(SessionReminders when) throws Exception {
        String webhookId = FakeDiscord.newWebhookId();
        discord.connect(campaign.gm(), campaign.sessionId(), FakeDiscord.link(webhookId)).get(10, TimeUnit.SECONDS);
        discord.options(campaign.gm(), campaign.sessionId(), new DiscordOptions(true, true, when));
        return webhookId;
    }

    private List<String> posted(String webhookId) {
        return fake.posted(webhookId).stream().map(body -> body.get("content").asString()).toList();
    }

    /** What was posted, once the campaign's messages given so far are through: a test message comes after them. */
    private List<String> postedBeforeATest(String webhookId) throws Exception {
        assertThat(discord.test(campaign.gm(), campaign.sessionId()).get(10, TimeUnit.SECONDS).posted()).isTrue();
        List<String> all = posted(webhookId);
        return all.subList(0, all.size() - 1);
    }

    @Nested
    class Planning {

        @Test
        void theGmPlansASession_andEverybodySeesIt() {
            ScheduleChangeDto change = done(schedule.plan(gm, at(friday, "  Chapter 3:\n the crypt ", false)));

            assertThat(change.posted()).isNull();
            assertThat(change.why()).isNull();
            ScheduleDto seen = schedule.of(alice);
            assertThat(seen.gm()).isFalse();
            assertThat(seen.discord()).isNull();
            assertThat(seen.timeZone()).isEqualTo(STOCKHOLM);
            assertThat(seen.sessions()).singleElement().satisfies(session -> {
                assertThat(session.startsAt()).isEqualTo(friday);
                assertThat(session.minutes()).isEqualTo(180);
                assertThat(session.note()).isEqualTo("Chapter 3: the crypt");
                assertThat(session.canceled()).isFalse();
                assertThat(session.movedFrom()).isNull();
                assertThat(session.absent()).isEmpty();
            });
            assertThat(schedule.of(gm).gm()).isTrue();
            assertThat(schedule.of(gm).discord()).isEqualTo("NONE");
        }

        @Test
        void aChangeReachesEveryBoard() {
            try (BrokerMessageRecorder.Watch gms = broker.watch(BoardEventPublisher.gmTopic(campaign.sessionId()));
                 BrokerMessageRecorder.Watch players = broker.watch(
                         BoardEventPublisher.playersTopic(campaign.sessionId()))) {
                plan(friday);

                assertThat(gms.payloads()).anySatisfy(payload -> assertThat(payload).contains("SCHEDULE_CHANGED"));
                assertThat(players.payloads()).anySatisfy(payload -> assertThat(payload).contains("SCHEDULE_CHANGED"));
            }
        }

        @Test
        void aNoteIsNoLongerThanIsTakenNow_butOneFromBeforeStays() {
            String note = "Bring your dice and a snack";
            PlannedSessionDto session = done(schedule.plan(gm, at(friday, note, false))).schedule().sessions()
                    .getFirst();
            limits.change(Map.of(Limit.SESSION_NOTE_LENGTH, 20L));
            try {
                assertThatCode(() -> done(schedule.change(gm, session.id(),
                        at(friday.plus(Duration.ofDays(1)), note, false)))).doesNotThrowAnyException();
                refused(() -> schedule.plan(gm, at(friday, note, false)), HttpStatus.BAD_REQUEST,
                        "A note can be at most 20 characters");
            } finally {
                limits.change(Map.of());
            }
        }

        @Test
        void aStartIsOnTheMinute_andSessionsComeEarliestFirst() {
            done(schedule.plan(gm, at(friday.plus(Duration.ofDays(7)).plusSeconds(42), null, false)));
            plan(friday);

            assertThat(schedule.of(gm).sessions()).extracting(PlannedSessionDto::startsAt)
                    .containsExactly(friday, friday.plus(Duration.ofDays(7)));
        }

        @Test
        void theLastSessionsSuggestTheNext() {
            plan(friday);
            plan(friday.plus(Duration.ofDays(7)));
            plan(friday.plus(Duration.ofDays(14)));

            assertThat(schedule.of(gm).previousSlots())
                    .containsExactly(friday.plus(Duration.ofDays(14)), friday.plus(Duration.ofDays(7)));
        }

        @Test
        void onlyTheGmPlans() {
            assertThat(refusal(() -> schedule.plan(alice, at(friday, null, false))))
                    .isEqualTo(SessionSchedule.GM_ONLY);
        }

        @ParameterizedTest
        @ValueSource(ints = {0, 29, 721})
        void aSessionLastsHalfAnHourToTwelveHours(int minutes) {
            assertThat(refusal(() -> schedule.plan(gm, new PlanSessionRequest(friday, minutes, STOCKHOLM, null,
                    false)))).isEqualTo("A session lasts from half an hour to 12 hours");
        }

        @Test
        void aTimeThatHasPassedIsRefused_butOneUnderWayIsNot() {
            assertThat(refusal(() -> schedule.plan(gm, at(Instant.now().minus(Duration.ofHours(4)), null, false))))
                    .isEqualTo(SessionSchedule.PASSED);

            PlannedSessionDto underWay = plan(Instant.now().minus(Duration.ofHours(1)).truncatedTo(ChronoUnit.MINUTES));

            assertThat(schedule.of(alice).sessions()).extracting(PlannedSessionDto::id).contains(underWay.id());
        }

        @Test
        void atMostTwoYearsAhead() {
            assertThat(refusal(() -> schedule.plan(gm, at(Instant.now().plus(Duration.ofDays(800)), null, false))))
                    .isEqualTo(SessionSchedule.TOO_FAR);
        }

        @Test
        void anUnknownTimeZoneIsRefused() {
            assertThat(refusal(() -> schedule.plan(gm, new PlanSessionRequest(friday, 180, "Mars/Olympus", null,
                    false)))).isEqualTo(SessionSchedule.NOT_A_ZONE);
        }

        @Test
        void aNoteIsAtMostTwoHundredCharacters() {
            assertThat(refusal(() -> schedule.plan(gm, at(friday, "x".repeat(201), false))))
                    .isEqualTo("A note is at most 200 characters");
            assertThat(done(schedule.plan(gm, at(friday, "  ", false))).schedule().sessions().getFirst().note())
                    .isNull();
        }

        @Test
        void atMostTwentySessionsAhead_canceledOnesNotCounted() {
            for (int week = 0; week < SessionSchedule.MAX_AHEAD; week++) {
                plan(friday.plus(Duration.ofDays(7L * week)));
            }

            assertThat(refusal(() -> schedule.plan(gm, at(friday.plus(Duration.ofDays(400)), null, false))))
                    .isEqualTo(SessionSchedule.TOO_MANY);

            UUID first = schedule.of(gm).sessions().getFirst().id();
            done(schedule.cancel(gm, first, false));
            plan(friday.plus(Duration.ofDays(400)));
        }
    }

    @Nested
    class Changing {

        @Test
        void movingASessionKeepsWhereItWas_andCountsAsANewVersion() {
            PlannedSessionDto session = plan(friday);
            Instant saturday = friday.plus(Duration.ofDays(1));

            PlannedSessionDto moved = done(schedule.change(gm, session.id(), at(saturday, "Moved!", false)))
                    .schedule().sessions().getFirst();

            assertThat(moved.startsAt()).isEqualTo(saturday);
            assertThat(moved.movedFrom()).isEqualTo(friday);
            assertThat(moved.note()).isEqualTo("Moved!");
            assertThat(moved.sequence()).isEqualTo(session.sequence() + 1);
            assertThat(moved.changedAt()).isAfterOrEqualTo(session.changedAt());
            // The previous slot is the one it had, from which the next is suggested.
            assertThat(schedule.of(gm).previousSlots()).containsExactly(friday);
        }

        @Test
        void aNewNoteIsNoNewTime() {
            PlannedSessionDto session = plan(friday);

            PlannedSessionDto renoted = done(schedule.change(gm, session.id(), at(friday, "Bring dice", false)))
                    .schedule().sessions().getFirst();

            assertThat(renoted.note()).isEqualTo("Bring dice");
            assertThat(renoted.movedFrom()).isNull();
            assertThat(renoted.sequence()).isEqualTo(session.sequence());
        }

        @Test
        void aLongerSessionIsANewVersionButNoMove() {
            PlannedSessionDto session = plan(friday);

            PlannedSessionDto longer = done(schedule.change(gm, session.id(),
                    new PlanSessionRequest(friday, 240, STOCKHOLM, null, false))).schedule().sessions().getFirst();

            assertThat(longer.minutes()).isEqualTo(240);
            assertThat(longer.movedFrom()).isNull();
            assertThat(longer.sequence()).isEqualTo(session.sequence() + 1);
        }

        @Test
        void savingWithoutAChangeChangesNothing() {
            PlannedSessionDto session = plan(friday);
            try (BrokerMessageRecorder.Watch gms = broker.watch(BoardEventPublisher.gmTopic(campaign.sessionId()))) {
                PlannedSessionDto same = done(schedule.change(gm, session.id(), at(friday, null, false)))
                        .schedule().sessions().getFirst();

                assertThat(same).isEqualTo(session);
                assertThat(gms.payloads()).noneSatisfy(payload -> assertThat(payload).contains("SCHEDULE_CHANGED"));
            }
        }

        @Test
        void aCanceledSessionStaysMarkedUntilItsStart_andCannotBeChanged() {
            PlannedSessionDto session = plan(friday);

            PlannedSessionDto canceled = done(schedule.cancel(gm, session.id(), false)).schedule().sessions()
                    .getFirst();

            assertThat(canceled.canceled()).isTrue();
            assertThat(canceled.sequence()).isEqualTo(session.sequence() + 1);
            assertThat(schedule.of(alice).sessions()).singleElement()
                    .satisfies(seen -> assertThat(seen.canceled()).isTrue());
            assertThat(refusal(() -> schedule.change(gm, session.id(), at(friday, null, false))))
                    .isEqualTo(SessionSchedule.CANCELED);
            assertThat(refusal(() -> schedule.cancel(gm, session.id(), false))).isEqualTo(SessionSchedule.CANCELED);
            assertThat(schedule.of(gm).previousSlots()).isEmpty();
        }

        @Test
        void aSessionThatIsOverCannotBeChanged() {
            PlannedSession over = planned.saveAndFlush(new PlannedSession(campaign.sessionId(),
                    Instant.now().minus(Duration.ofDays(2)), 180, STOCKHOLM, null, Instant.now()));

            assertThat(refusal(() -> schedule.change(gm, over.getId(), at(friday, null, false))))
                    .isEqualTo(SessionSchedule.OVER);
            // Nor is it shown; it still suggests the next one.
            assertThat(schedule.of(gm).sessions()).isEmpty();
            assertThat(schedule.of(gm).previousSlots()).containsExactly(over.getStartsAt());
        }

        @Test
        void anotherCampaignsSessionIsNotFound() {
            TestCampaign other = TestCampaign.create(sessions, members, snapshots, "Other", "Bo");
            Memberships.Member otherGm = member(other.gm());
            PlannedSessionDto session = plan(friday);

            assertThat(refusal(() -> schedule.change(otherGm, session.id(), at(friday, null, false))))
                    .isEqualTo(SessionSchedule.NOT_PLANNED);
            assertThat(refusal(() -> schedule.download(otherGm, session.id()))).isEqualTo(SessionSchedule.NOT_PLANNED);
            assertThat(refusal(() -> schedule.change(gm, UUID.randomUUID(), at(friday, null, false))))
                    .isEqualTo(SessionSchedule.NOT_PLANNED);
        }
    }

    @Nested
    class Posting {

        @Test
        void aSessionPlannedMovedAndCanceledIsPostedWhenTheGmAsks() throws Exception {
            String webhookId = connectDiscord(SessionReminders.DAY_BEFORE);

            ScheduleChangeDto planning = done(schedule.plan(gm, at(friday, "Chapter 3", true)));
            UUID id = planning.schedule().sessions().getFirst().id();
            ScheduleChangeDto moving = done(schedule.change(gm, id, at(friday.plus(Duration.ofHours(1)), null, true)));
            ScheduleChangeDto renoting = done(schedule.change(gm, id, at(friday.plus(Duration.ofHours(1)), "Snacks",
                    true)));
            ScheduleChangeDto canceling = done(schedule.cancel(gm, id, true));

            assertThat(List.of(planning, moving, renoting, canceling)).allSatisfy(change -> {
                assertThat(change.posted()).isTrue();
                assertThat(change.why()).isNull();
            });
            long at = friday.getEpochSecond();
            long later = at + 3600;
            assertThat(posted(webhookId)).containsExactly(
                    "📅 Next session: **<t:" + at + ":F>** (<t:" + at + ":R>). Chapter 3.",
                    "📅 Session moved: now **<t:" + later + ":F>** (<t:" + later + ":R>), not <t:" + at + ":f>.",
                    "📅 Next session: **<t:" + later + ":F>** (<t:" + later + ":R>). Snacks.",
                    "📅 The session of <t:" + later + ":F> is canceled. No new date yet.");
            assertThat(schedule.of(gm).discord()).isEqualTo("CONNECTED");
        }

        @Test
        void aCanceledSessionNamesTheNextOne() throws Exception {
            String webhookId = connectDiscord(SessionReminders.NONE);
            PlannedSessionDto first = plan(friday);
            plan(friday.plus(Duration.ofDays(7)));

            done(schedule.cancel(gm, first.id(), true));

            assertThat(posted(webhookId)).singleElement().asString()
                    .endsWith("Next session: **<t:" + friday.plus(Duration.ofDays(7)).getEpochSecond() + ":F>**.");
        }

        @Test
        void nothingIsPostedUnasked() throws Exception {
            String webhookId = connectDiscord(SessionReminders.DAY_BEFORE);

            plan(friday);

            assertThat(postedBeforeATest(webhookId)).isEmpty();
        }

        @Test
        void withoutAChannelTheGmIsToldWhy_andThePlanStands() {
            ScheduleChangeDto change = done(schedule.plan(gm, at(friday, null, true)));

            assertThat(change.posted()).isFalse();
            assertThat(change.why()).isNotBlank();
            assertThat(change.schedule().sessions()).hasSize(1);
        }
    }

    @Nested
    class CantMakeIt {

        @Test
        void aPlayerWhoCantMakeItIsShownToAll_andToldInDiscordOnce() throws Exception {
            String webhookId = connectDiscord(SessionReminders.NONE);
            PlannedSessionDto session = plan(friday);

            ScheduleDto theirs = schedule.absent(alice, session.id(), true);
            schedule.absent(alice, session.id(), true);

            assertThat(theirs.sessions().getFirst().absentYou()).isTrue();
            assertThat(theirs.sessions().getFirst().absent()).containsExactly("Alice");
            PlannedSessionDto seenByGm = schedule.of(gm).sessions().getFirst();
            assertThat(seenByGm.absent()).containsExactly("Alice");
            assertThat(seenByGm.absentYou()).isFalse();
            await().atMost(Duration.ofSeconds(10)).untilAsserted(() -> assertThat(posted(webhookId))
                    .containsExactly("📅 **Alice** can't make it on <t:" + friday.getEpochSecond() + ":F>."));

            ScheduleDto after = schedule.absent(alice, session.id(), false);

            assertThat(after.sessions().getFirst().absent()).isEmpty();
            assertThat(postedBeforeATest(webhookId)).containsExactly(
                    "📅 **Alice** can't make it on <t:" + friday.getEpochSecond() + ":F>.",
                    "📅 **Alice** can make it on <t:" + friday.getEpochSecond() + ":F> after all.");
        }

        @Test
        void playersAreListedByName() {
            Memberships.Member bo = member(campaign.join(members, "bo"));
            PlannedSessionDto session = plan(friday);

            schedule.absent(bo, session.id(), true);
            schedule.absent(alice, session.id(), true);

            assertThat(schedule.of(gm).sessions().getFirst().absent()).containsExactly("Alice", "bo");
        }

        @Test
        void onlyPlayersSaySo() {
            PlannedSessionDto session = plan(friday);

            assertThat(refusal(() -> schedule.absent(gm, session.id(), true)))
                    .isEqualTo(SessionSchedule.PLAYERS_ONLY);
        }

        @Test
        void notForACanceledSession() {
            PlannedSessionDto session = plan(friday);
            done(schedule.cancel(gm, session.id(), false));

            assertThat(refusal(() -> schedule.absent(alice, session.id(), true)))
                    .isEqualTo(SessionSchedule.CANCELED);
        }
    }

    @Nested
    class Members {

        @Test
        void aPlaceOfAnotherBrowserIsNotFound() {
            TestCampaign other = TestCampaign.create(sessions, members, snapshots, "Other", "Bo");

            assertThat(refusal(() -> memberships.of(List.of(campaign.gm()), null, other.gm().participantId())))
                    .isEqualTo("Not your campaign");
            assertThat(refusal(() -> memberships.of(List.of(), null, UUID.randomUUID())))
                    .isEqualTo("Not your campaign");
            // A login names its campaign too.
            ParticipantPrincipal forged = new ParticipantPrincipal(other.gm().participantId(), campaign.sessionId(),
                    other.gm().role());
            assertThat(refusal(() -> memberships.of(List.of(forged), null, other.gm().participantId())))
                    .isEqualTo("Not your campaign");
        }

        @Test
        void aSignedInUsersPlacesAreTheirsFromAnyBrowser() {
            UUID user = newUser("dana");
            SessionInfo theirs = sessions.create(new CreateSessionRequest("Dana's game", "GM"), user);
            UUID asPlayer = members.join(new JoinSessionRequest(campaign.joinCode(), "Dana", null), user).info()
                    .participantId();

            assertThat(memberships.of(List.of(), user, asPlayer).gm()).isFalse();
            assertThat(schedule.of(memberships.of(List.of(), user, asPlayer)).account()).isTrue();
            assertThat(schedule.of(alice).account()).isFalse();
            assertThat(memberships.all(List.of(campaign.gm()), user)).extracting(Memberships.Member::participantId)
                    .containsExactlyInAnyOrder(campaign.gm().participantId(), asPlayer, theirs.participantId());
            assertThat(memberships.all(List.of(), null)).isEmpty();
        }

        @Test
        void theHomePageGetsEachCampaignsSessions() {
            PlannedSessionDto session = plan(friday);
            TestCampaign other = TestCampaign.create(sessions, members, snapshots, "Other", "Bo");

            List<LoginScheduleDto> all = schedule.ofAll(memberships.all(List.of(campaign.player(), other.gm()), null));

            assertThat(all).extracting(LoginScheduleDto::participantId)
                    .containsExactly(campaign.player().participantId(), other.gm().participantId());
            assertThat(all.getFirst().schedule().sessions()).extracting(PlannedSessionDto::id)
                    .containsExactly(session.id());
            assertThat(all.getLast().schedule().sessions()).isEmpty();
            assertThat(all.getLast().schedule().gm()).isTrue();
            assertThat(schedule.ofAll(List.of())).isEmpty();
        }
    }

    @Nested
    class Calendars {

        @Test
        void aSessionDownloadsAsACalendarFileNamedByCampaignAndDay() {
            PlannedSessionDto session = plan(friday);

            SessionSchedule.Download file = schedule.download(alice, session.id());

            assertThat(file.filename()).startsWith("The Haunted Keep ").endsWith(".ics");
            assertThat(file.body()).contains("UID:" + session.id() + "@remoterpg", "SUMMARY:The Haunted Keep",
                    "SEQUENCE:0");
        }

        @Test
        void aGuestsFeedHasTheirCampaign_madeOnce() {
            PlannedSessionDto session = plan(friday);

            CalendarFeedDto address = feedAddress(alice);

            assertThat(address.kind()).isEqualTo("GAME");
            assertThat(address.path()).startsWith(CalendarFeeds.PATH + "?key=");
            assertThat(feedAddress(alice)).isEqualTo(address);
            String calendar = feeds.render(key(address), "Apple Calendar");
            assertThat(calendar).contains("X-WR-CALNAME:The Haunted Keep (RemoteRPG)",
                    "UID:" + session.id() + "@remoterpg");
        }

        @Test
        void eachFetchIsNoted_googlesApart() {
            CalendarFeedDto address = feedAddress(alice);
            assertThat(schedule.of(alice).feed().googleCheckedAt()).isNull();

            feeds.render(key(address), "Google-Calendar-Importer");

            assertThat(schedule.of(alice).feed().googleCheckedAt()).isNotNull();
            assertThat(schedule.of(alice).feed().otherCheckedAt()).isNull();

            feeds.render(key(address), null);

            assertThat(schedule.of(alice).feed().otherCheckedAt()).isNotNull();
        }

        @Test
        void aCanceledSessionIsInTheFeedMarkedSo() {
            PlannedSessionDto session = plan(friday);
            done(schedule.cancel(gm, session.id(), false));

            String calendar = feeds.render(key(feedAddress(gm)), "Thunderbird");

            assertThat(calendar).contains("STATUS:CANCELLED", "SUMMARY:Canceled: The Haunted Keep", "SEQUENCE:1");
        }

        @Test
        void aSignedInUsersFeedHasAllTheirCampaigns_alsoThoseTheyRun() {
            UUID user = newUser("erin");
            SessionInfo theirs = sessions.create(new CreateSessionRequest("Erin's game", "GM"), user);
            UUID asPlayer = members.join(new JoinSessionRequest(campaign.joinCode(), "Erin", null), user).info()
                    .participantId();
            Memberships.Member erinsGm = memberships.of(List.of(), user, theirs.participantId());
            PlannedSessionDto here = plan(friday);
            PlannedSessionDto there = done(schedule.plan(erinsGm, at(friday.plus(Duration.ofDays(1)), null, false)))
                    .schedule().sessions().getFirst();

            CalendarFeedDto address = feedAddress(memberships.of(List.of(), user, asPlayer));

            assertThat(address.kind()).isEqualTo("ACCOUNT");
            assertThat(feedAddressOfUser(user)).isEqualTo(address);
            assertThat(feeds.render(key(address), "Outlook")).contains("X-WR-CALNAME:RemoteRPG",
                    "UID:" + here.id() + "@remoterpg", "UID:" + there.id() + "@remoterpg",
                    "SUMMARY:The Haunted Keep", "SUMMARY:Erin's game");
        }

        @Test
        void aNewAddressEmptiesTheOld_whichIsGoneAfterAMonth() {
            plan(friday);
            CalendarFeedDto old = feedAddress(alice);

            CalendarFeedDto renewed = feedRenew(alice);

            assertThat(renewed.path()).isNotEqualTo(old.path());
            assertThat(feeds.render(key(old), "Outlook")).doesNotContain("BEGIN:VEVENT");
            assertThat(feeds.render(key(renewed), "Outlook")).contains("BEGIN:VEVENT");

            CalendarFeed replaced = feedRows.findByToken(key(old)).orElseThrow();
            replaced.setReplacedAt(Instant.now().minus(CalendarFeeds.EMPTY_FOR).minusSeconds(60));
            feedRows.saveAndFlush(replaced);

            assertThatThrownBy(() -> feeds.render(key(old), "Outlook")).isInstanceOf(ResponseStatusException.class)
                    .hasMessageContaining("410");
        }

        /** An address replaced three months ago is forgotten: it is not found anymore; one replaced since is kept. */
        @Test
        void anAddressReplacedThreeMonthsAgoIsForgotten() {
            plan(friday);
            CalendarFeedDto old = feedAddress(alice);
            CalendarFeedDto since = feedRenew(alice);
            CalendarFeedDto now = feedRenew(alice);
            CalendarFeed longAgo = feedRows.findByToken(key(old)).orElseThrow();
            longAgo.setReplacedAt(Instant.now().minus(CalendarFeeds.FORGOTTEN_AFTER).minusSeconds(60));
            feedRows.saveAndFlush(longAgo);

            feeds.forgetReplaced(Instant.now());

            assertThatThrownBy(() -> feeds.render(key(old), "Outlook")).isInstanceOf(ResponseStatusException.class)
                    .hasMessageContaining("404");
            assertThat(feeds.render(key(since), "Outlook")).as("replaced just now").doesNotContain("BEGIN:VEVENT");
            assertThat(feeds.render(key(now), "Outlook")).contains("BEGIN:VEVENT");
        }

        /**
         * At most five addresses are made for one owner, a guest's place or a user, in a day (the first one counts
         * too): asked for a sixth, the one in use stays; a day after the first, one more may be made.
         */
        @ParameterizedTest(name = "a user''s {0}")
        @ValueSource(booleans = {false, true})
        void atMostFiveAddressesAreMadeForOneOwnerADay(boolean user) {
            UUID gil = user ? newUser("gil") : null;
            Supplier<CalendarFeedDto> address = user ? () -> feedAddressOfUser(gil) : () -> feedAddress(alice);
            Supplier<CalendarFeedDto> renew = user ? () -> feedRenewOfUser(gil) : () -> feedRenew(alice);
            CalendarFeedDto first = address.get();
            for (int made = 1; made < CalendarFeeds.MADE_AT_MOST; made++) {
                renew.get();
            }
            CalendarFeedDto inUse = address.get();

            assertThatThrownBy(renew::get).isInstanceOf(ResponseStatusException.class).hasMessageContaining("429");
            assertThat(address.get().path()).as("the one in use").isEqualTo(inUse.path());
            assertThat(feedRows.findByToken(key(inUse)).orElseThrow().getReplacedAt()).isNull();

            CalendarFeed firstMade = feedRows.findByToken(key(first)).orElseThrow();
            firstMade.setCreatedAt(firstMade.getCreatedAt().minus(CalendarFeeds.MADE_WITHIN));
            feedRows.saveAndFlush(firstMade);
            assertThat(renew.get().path()).as("a day after the first").isNotEqualTo(inUse.path());
            assertThatThrownBy(renew::get).isInstanceOf(ResponseStatusException.class).hasMessageContaining("429");
        }

        /**
         * New addresses asked for at the same moment, many of them, make no more than five a day either, and the others
         * are refused; one address stays in use.
         */
        @ParameterizedTest(name = "a user''s {0}")
        @ValueSource(booleans = {false, true})
        void newAddressesAskedForAtTheSameMomentAreMadeNoMoreThanFiveADay(boolean user) {
            UUID ida = user ? newUser("ida") : null;
            Supplier<CalendarFeedDto> renew = user ? () -> feedRenewOfUser(ida) : () -> feedRenew(alice);
            if (user) {
                feedAddressOfUser(ida);
            } else {
                feedAddress(alice);
            }
            int asked = 40;
            CountDownLatch start = new CountDownLatch(1);
            List<CompletableFuture<String>> answers = new ArrayList<>();
            try (ExecutorService requests = Executors.newVirtualThreadPerTaskExecutor()) {
                for (int i = 0; i < asked; i++) {
                    answers.add(CompletableFuture.supplyAsync(() -> {
                        try {
                            start.await();
                            renew.get();
                            return "made";
                        } catch (ResponseStatusException e) {
                            return String.valueOf(e.getStatusCode().value());
                        } catch (Exception e) {
                            return e.getClass().getSimpleName();
                        }
                    }, requests));
                }
                start.countDown();
            }

            Map<String, Long> answered = answers.stream().map(CompletableFuture::join)
                    .collect(Collectors.groupingBy(answer -> answer, Collectors.counting()));
            assertThat(answered).containsExactlyInAnyOrderEntriesOf(Map.of("made", CalendarFeeds.MADE_AT_MOST - 1L,
                    "429", asked - CalendarFeeds.MADE_AT_MOST + 1L));
            Instant aDayAgo = Instant.now().minus(CalendarFeeds.MADE_WITHIN);
            assertThat(user ? feedRows.countByUserIdAndCreatedAtAfter(ida, aDayAgo)
                    : feedRows.countByParticipantIdAndCreatedAtAfter(alice.participantId(), aDayAgo))
                    .isEqualTo(CalendarFeeds.MADE_AT_MOST);
            assertThat(user ? feedRows.findByUserIdAndReplacedAtIsNull(ida)
                    : feedRows.findByParticipantIdAndReplacedAtIsNull(alice.participantId())).isPresent();
        }

        /**
         * A user's address made before they were last blocked (see BlockingHttpTests for the blocks themselves) shows
         * nothing, nor does their schedule show it as theirs; asked for, it is replaced by a new one that shows their
         * sessions.
         */
        @Test
        void anAddressFromBeforeTheUsersLastBlockIsNotTheirsAnyMore() {
            UUID user = newUser("gus");
            SessionInfo theirs = sessions.create(new CreateSessionRequest("Gus's game", "GM"), user);
            Memberships.Member gusGm = memberships.of(List.of(), user, theirs.participantId());
            done(schedule.plan(gusGm, at(friday, null, false)));
            CalendarFeedDto old = feedAddressOfUser(user);
            assertThat(schedule.of(gusGm).feed()).isNotNull();
            assertThat(feeds.render(key(old), "Outlook")).contains("BEGIN:VEVENT");

            AppUser row = userRows.findById(user).orElseThrow();
            row.setTimesBlocked(row.getTimesBlocked() + 1); // blocked once since, and let back in
            userRows.saveAndFlush(row);

            assertThat(schedule.of(gusGm).feed()).as("the old address's state").isNull();
            assertThat(feeds.render(key(old), "Outlook")).doesNotContain("BEGIN:VEVENT");
            CalendarFeedDto now = feedAddressOfUser(user);
            assertThat(now.path()).isNotEqualTo(old.path());
            assertThat(feeds.render(key(now), "Outlook")).contains("BEGIN:VEVENT");
            assertThat(schedule.of(gusGm).feed()).isNotNull();
        }

        /**
         * A request let in as a user before their last block (with the count they had then) is given no address and
         * ends none of theirs, made since then; one let in now is.
         */
        @Test
        void aRequestLetInBeforeTheUsersLastBlockIsGivenNoAddress_andEndsNoneOfTheirs() {
            UUID user = newUser("hal");
            SessionInfo theirs = sessions.create(new CreateSessionRequest("Hal's game", "GM"), user);
            done(schedule.plan(memberships.of(List.of(), user, theirs.participantId()), at(friday, null, false)));
            AppUser row = userRows.findById(user).orElseThrow();
            row.setTimesBlocked(1); // blocked once, and let back in
            userRows.saveAndFlush(row);
            CalendarFeedDto hers = feeds.addressOfUser(user, 1);

            assertThatThrownBy(() -> feeds.addressOfUser(user, 0)).isInstanceOf(ResponseStatusException.class)
                    .hasMessageContaining("404");
            assertThatThrownBy(() -> feeds.renewOfUser(user, 0)).isInstanceOf(ResponseStatusException.class)
                    .hasMessageContaining("404");
            assertThat(feeds.render(key(hers), "Outlook")).as("hers, still in use").contains("BEGIN:VEVENT");
            assertThat(feeds.addressOfUser(user, 1).path()).isEqualTo(hers.path());
        }

        @Test
        void aSignedInUserMayRenewTheirsToo() {
            UUID user = newUser("fay");
            CalendarFeedDto old = feedAddressOfUser(user);

            assertThat(feedRenewOfUser(user).path()).isNotEqualTo(old.path());
        }

        @ParameterizedTest
        @ValueSource(strings = {"", "short", "not a token at all!", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"})
        void anUnknownAddressIsNotFound(String token) {
            assertThatThrownBy(() -> feeds.render(token, null)).isInstanceOf(ResponseStatusException.class)
                    .hasMessageContaining("404");
            assertThatThrownBy(() -> feeds.render(null, null)).isInstanceOf(ResponseStatusException.class);
        }

        /** A removed guest's address is gone, as any unknown address. */
        @Test
        void aRemovedGuestsFeedIsNotFound() {
            plan(friday);
            CalendarFeedDto address = feedAddress(alice);

            members.removeParticipant(campaign.gm(), null, campaign.sessionId(), alice.participantId());

            assertThatThrownBy(() -> feeds.render(key(address), "Outlook"))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        }

        /** A removed guest's addresses, the one in use and those it replaced, go with the place. */
        @Test
        void aRemovedGuestsAddressesAreDeleted() {
            CalendarFeedDto replaced = feedAddress(alice);
            CalendarFeedDto inUse = feedRenew(alice);
            CalendarFeedDto others = feedAddress(gm);

            members.removeParticipant(campaign.gm(), null, campaign.sessionId(), alice.participantId());

            assertThat(feedRows.findByToken(key(replaced))).isEmpty();
            assertThat(feedRows.findByToken(key(inUse))).isEmpty();
            assertThat(feedRows.findByToken(key(others))).isPresent();
        }

        /** A deleted campaign's guests' addresses go with it. */
        @Test
        void aDeletedCampaignsGuestAddressesAreDeleted() {
            CalendarFeedDto address = feedAddress(alice);

            sessions.deleteCampaign(campaign.sessionId());

            assertThat(feedRows.findByToken(key(address))).isEmpty();
        }

        private static String key(CalendarFeedDto address) {
            return address.path().substring(address.path().indexOf("?key=") + 5);
        }
    }

    @Nested
    class Reminders {

        Instant start;

        @BeforeEach
        void farAhead() {
            start = Instant.now().plus(Duration.ofDays(300L + 3L * REMINDER_SLOT.getAndIncrement()))
                    .truncatedTo(ChronoUnit.HOURS);
        }

        @Test
        void theDayBeforeItIsCalledToMindOnce() throws Exception {
            String webhookId = connectDiscord(SessionReminders.DAY_BEFORE);
            plan(start);

            reminders.remind(start.minus(Duration.ofHours(25)));
            reminders.remind(start.minus(Duration.ofHours(23)));
            reminders.remind(start.minus(Duration.ofHours(22)));

            assertThat(postedBeforeATest(webhookId)).containsExactly("⏰ **The Haunted Keep** starts <t:"
                    + start.getEpochSecond() + ":R>, at <t:" + start.getEpochSecond() + ":t>.");
        }

        @Test
        void bothRemindersWhenAsked_andAMovedSessionGetsThemAgain() throws Exception {
            String webhookId = connectDiscord(SessionReminders.BOTH);
            PlannedSessionDto session = plan(start);

            reminders.remind(start.minus(Duration.ofHours(23)));
            reminders.remind(start.minus(Duration.ofMinutes(110)));
            Instant later = start.plus(Duration.ofHours(1));
            done(schedule.change(gm, session.id(), at(later, null, false)));
            planned.findById(session.id()).ifPresent(moved -> {
                // As if it was moved the week before.
                moved.setChangedAt(later.minus(Duration.ofDays(7)));
                planned.saveAndFlush(moved);
            });
            reminders.remind(later.minus(Duration.ofHours(23)));

            assertThat(postedBeforeATest(webhookId)).hasSize(3).allSatisfy(text -> assertThat(text).startsWith("⏰"));
        }

        @Test
        void noReminderWithoutAChannel_orWhenTheyAreOff() throws Exception {
            plan(start);
            reminders.remind(start.minus(Duration.ofHours(23)));
            assertThat(planned.findById(schedule.of(gm).sessions().getFirst().id()).orElseThrow().getDayRemindedAt())
                    .isNull();

            String webhookId = connectDiscord(SessionReminders.NONE);
            reminders.remind(start.minus(Duration.ofHours(22)));

            assertThat(postedBeforeATest(webhookId)).isEmpty();
        }

        /** A deleted campaign's players are not reminded, but are when it is restored in time. */
        @Test
        void noneFromTheTrash_andTheyAreStillDueOnceRestored() throws Exception {
            String webhookId = connectDiscord(SessionReminders.DAY_BEFORE);
            plan(start);
            deletion.delete(gm.sessionId(), false);
            reminders.remind(start.minus(Duration.ofHours(23)));

            trash.restore(gm.sessionId());
            reminders.remind(start.minus(Duration.ofHours(22)));

            assertThat(postedBeforeATest(webhookId)).hasSize(1);
        }

        @Test
        void theTickLooksForThemWithoutFailing() {
            reminders.tick();
        }
    }

    private UUID newUser(String name) {
        String subject = name + "-" + UUID.randomUUID();
        Users.Account account = Users.Account.google(subject, subject + "@example.com", true, name);
        users.signedIn(account, null);
        AppUser user = users.userOf(account).orElseThrow();
        return user.getId();
    }

    /** A change let in before the last GM left is refused after it: nobody would be there to cancel the session. */
    @Test
    void aChangeOfAGmWhoHasLeftMeanwhileIsRefused() throws Exception {
        PlanSessionRequest request = new PlanSessionRequest(friday, 240, STOCKHOLM, "", false);
        schedule.plan(gm, request).get(5, TimeUnit.SECONDS);
        UUID session = schedule.of(gm).sessions().getFirst().id();
        members.removeMember(gm.sessionId(), gm.participantId());

        List<Supplier<CompletableFuture<ScheduleChangeDto>>> changes = List.of(() -> schedule.plan(gm, request),
                () -> schedule.change(gm, session, request), () -> schedule.cancel(gm, session, false));
        for (Supplier<CompletableFuture<ScheduleChangeDto>> late : changes) {
            assertThatThrownBy(late::get).isInstanceOf(ResponseStatusException.class)
                    .hasMessageContaining(SessionSchedule.GM_ONLY);
        }
        assertThat(schedule.of(alice).sessions()).allMatch(PlannedSessionDto::canceled);
    }
}
