package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.CalendarFeed;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.CalendarFeedDto;
import se.eris.rrpg.remoterpg.repository.CalendarFeedRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.PlannedSessionRepository;
import se.eris.rrpg.remoterpg.security.UserAccess;

import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * What a request for a user's calendar address may do in the moments the database tests cannot hold it in (see
 * BlockingHttpTests and SessionScheduleTests for the rest): the user's count as read here stands for what it is by
 * then.
 */
class CalendarFeedsTests {

    private final CalendarFeedRepository feeds = mock(CalendarFeedRepository.class);
    private final Users users = mock(Users.class);
    private final ParticipantRepository participants = mock(ParticipantRepository.class);
    private final CalendarFeeds calendarFeeds = new CalendarFeeds(feeds, mock(PlannedSessionRepository.class),
            participants, mock(GameSessionRepository.class), mock(CampaignDiscord.class), users);
    private final UUID user = UUID.randomUUID();

    /** A request let in as the user while they are blocked (never so: a guard) is given and makes nothing. */
    @Test
    void nothingIsGivenOrMadeWhileTheUserIsBlocked_whateverTheRequestWasLetInWith() {
        when(users.timesBlocked(Set.of(user))).thenReturn(Map.of(user, Users.NEVER_COUNTS));

        assertThatThrownBy(() -> calendarFeeds.addressOfUser(user, Users.NEVER_COUNTS))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThatThrownBy(() -> calendarFeeds.renewOfUser(user, Users.NEVER_COUNTS))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        verify(feeds, never()).saveAndFlush(any());
    }

    /**
     * A request let in before a block, asking once the block is in (the user blocked now, or let back in since), is not
     * given the address in use, though it was made as the request was let in: nothing is given from the block on.
     */
    @ParameterizedTest(name = "blocked {0} times now")
    @ValueSource(ints = {Users.NEVER_COUNTS, 1})
    void anAddressInUseIsNotGivenToARequestLetInBeforeTheUsersLastBlock(int timesBlockedNow) {
        when(users.timesBlocked(Set.of(user))).thenReturn(Map.of(user, timesBlockedNow));
        CalendarFeed inUse = new CalendarFeed("t".repeat(43), user, null, null, 0, Instant.now());
        when(feeds.findByUserIdAndReplacedAtIsNull(user)).thenReturn(Optional.of(inUse));

        assertThatThrownBy(() -> calendarFeeds.addressOfUser(user, 0))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        verify(feeds, never()).saveAndFlush(any());
    }

    /**
     * A place's address made while it was a guest's is theirs no more once a user has taken the place over: it shows
     * nothing, and a request let in as the guest's place (before the takeover) is given and makes nothing, while one
     * let in as the user's place is given a new address, made as theirs.
     */
    @Test
    void aPlacesAddressMadeAsAGuestsIsTheirsNoMoreOnceAUserHasThePlace() {
        Participant place = new Participant(UUID.randomUUID(), "Ulla", Role.PLAYER);
        place.setUserId(user); // taken over
        when(participants.findCommitted(Set.of(place.getId()))).thenReturn(Map.of(place.getId(), place));
        when(users.timesBlocked(Set.of(user))).thenReturn(Map.of(user, 0));
        CalendarFeed guests = new CalendarFeed("g".repeat(43), null, place.getId(), null, 0, Instant.now());
        when(feeds.findByParticipantIdAndReplacedAtIsNull(place.getId())).thenReturn(Optional.of(guests));
        when(feeds.saveAndFlush(any())).thenAnswer(call -> call.getArgument(0));
        Memberships.Member member = new Memberships.Member(place.getId(), place.getSessionId(), Role.PLAYER, null,
                "Ulla");
        assertThat(calendarFeeds.stateOf(member)).as("the guest's address, shown no more").isNull();

        assertThatThrownBy(() -> calendarFeeds.address(member, UserAccess.KeptWith.GUEST))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThatThrownBy(() -> calendarFeeds.renew(member, UserAccess.KeptWith.GUEST))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        verify(feeds, never()).saveAndFlush(any());

        CalendarFeedDto hers = calendarFeeds.address(member, new UserAccess.KeptWith(user, 0));
        assertThat(hers.path()).doesNotContain(guests.getToken());
        assertThat(guests.getReplacedAt()).isNotNull();
        ArgumentCaptor<CalendarFeed> made = ArgumentCaptor.forClass(CalendarFeed.class);
        verify(feeds, times(2)).saveAndFlush(made.capture());
        assertThat(made.getValue().getPlaceUserId()).isEqualTo(user);
        when(feeds.findByParticipantIdAndReplacedAtIsNull(place.getId())).thenReturn(Optional.of(made.getValue()));
        assertThat(calendarFeeds.stateOf(member)).as("hers").isNotNull();
    }

    /**
     * A request let in before the user's last block whose check passed just before it (the count read here as it was)
     * ends no address the user was given since, with a higher count: it is given nothing instead.
     */
    @Test
    void aRequestEndsNoAddressMadeSinceItWasLetIn() {
        when(users.timesBlocked(Set.of(user))).thenReturn(Map.of(user, 1));
        CalendarFeed since = new CalendarFeed("t".repeat(43), user, null, null, 2, Instant.now());
        when(feeds.findByUserIdAndReplacedAtIsNull(user)).thenReturn(Optional.of(since));

        assertThatThrownBy(() -> calendarFeeds.addressOfUser(user, 1))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThatThrownBy(() -> calendarFeeds.renewOfUser(user, 1))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        verify(feeds, never()).saveAndFlush(any());
    }

    /**
     * Requests for one owner's address wait for each other, not for other owners': one held while it reads under the
     * owner's lock (as by the database) holds up nobody else's; once they are done, no owner's lock is kept.
     */
    @Test
    void oneOwnersRequestHoldsUpNoOtherOwners() throws Exception {
        UUID other = UUID.randomUUID();
        when(users.timesBlocked(any())).thenAnswer(call -> call.<Set<UUID>>getArgument(0).stream()
                .collect(Collectors.toMap(id -> id, _ -> 0)));
        CountDownLatch reading = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        when(feeds.findByUserIdAndReplacedAtIsNull(user)).thenReturn(Optional.empty()).thenAnswer(_ -> {
            reading.countDown(); // read again under the lock: none in use, so one is made
            assertThat(release.await(10, TimeUnit.SECONDS)).isTrue();
            return Optional.empty();
        });
        when(feeds.findByUserIdAndReplacedAtIsNull(other)).thenReturn(Optional.empty());
        when(feeds.saveAndFlush(any())).thenAnswer(call -> call.getArgument(0));
        CompletableFuture<CalendarFeedDto> held = CompletableFuture.supplyAsync(() -> calendarFeeds.addressOfUser(user,
                0));
        assertThat(reading.await(5, TimeUnit.SECONDS)).isTrue();

        assertThat(CompletableFuture.supplyAsync(() -> calendarFeeds.addressOfUser(other, 0)).get(5, TimeUnit.SECONDS))
                .as("another owner's, meanwhile").isNotNull();
        assertThat(calendarFeeds.lockedOwners()).isEqualTo(1);
        release.countDown();
        assertThat(held.get(5, TimeUnit.SECONDS)).isNotNull();
        assertThat(calendarFeeds.lockedOwners()).isZero();
    }

    /**
     * What needs no lock does not wait for the owner's other requests: an address in use, made as the request was let
     * in, is given, and a new one once too many were made today is refused, while another request holds the lock.
     */
    @Test
    void anAddressInUseAndARefusalAreGivenWithoutWaitingForTheOwnersLock() throws Exception {
        when(users.timesBlocked(any())).thenReturn(Map.of(user, 0));
        CountDownLatch reading = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        CalendarFeed inUse = new CalendarFeed("token", user, null, null, 0, Instant.now());
        when(feeds.findByUserIdAndReplacedAtIsNull(user)).thenReturn(Optional.empty()).thenAnswer(_ -> {
            reading.countDown();
            assertThat(release.await(10, TimeUnit.SECONDS)).isTrue();
            return Optional.empty();
        }).thenReturn(Optional.of(inUse));
        when(feeds.saveAndFlush(any())).thenAnswer(call -> call.getArgument(0));
        CompletableFuture<CalendarFeedDto> held = CompletableFuture.supplyAsync(() -> calendarFeeds.addressOfUser(user,
                0));
        assertThat(reading.await(5, TimeUnit.SECONDS)).isTrue();

        when(feeds.countByUserIdAndCreatedAtAfter(eq(user), any())).thenReturn(5L);
        CompletableFuture<CalendarFeedDto> refused = CompletableFuture.supplyAsync(() -> calendarFeeds.renewOfUser(user,
                0));
        assertThat(CompletableFuture.supplyAsync(() -> calendarFeeds.addressOfUser(user, 0)).get(5, TimeUnit.SECONDS))
                .as("the address in use, meanwhile").isNotNull();
        assertThatThrownBy(() -> refused.get(5, TimeUnit.SECONDS)).hasCauseInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("429");
        release.countDown();
        assertThat(held.get(5, TimeUnit.SECONDS)).isNotNull();
    }

    /** Nothing is made within a transaction, where what one request makes would not be seen by the next one. */
    @Test
    void nothingIsMadeWithinATransaction() {
        when(users.timesBlocked(any())).thenReturn(Map.of(user, 0));
        TransactionSynchronizationManager.setActualTransactionActive(true);
        try {
            assertThatThrownBy(() -> calendarFeeds.addressOfUser(user, 0)).isInstanceOf(IllegalStateException.class);
            assertThatThrownBy(() -> calendarFeeds.renewOfUser(user, 0)).isInstanceOf(IllegalStateException.class);
        } finally {
            TransactionSynchronizationManager.setActualTransactionActive(false);
        }
        verify(feeds, never()).saveAndFlush(any());
        assertThat(calendarFeeds.lockedOwners()).isZero();
    }
}
