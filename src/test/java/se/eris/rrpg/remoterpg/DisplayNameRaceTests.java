package se.eris.rrpg.remoterpg;

import org.jspecify.annotations.NonNull;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.UpdateUserRequest;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.SignIns;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.service.Users.Account;
import se.eris.rrpg.remoterpg.service.Users.Actor;
import se.eris.rrpg.remoterpg.service.Users.ServerRole;
import se.eris.rrpg.remoterpg.service.VttCampaigns;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.LockSupport;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Display names while something else happens at the same moment (see AccessControl.md): somebody renamed as they come
 * into a campaign has their new name there, and a name goes to one of two who take it at once.
 */
@ApplicationTest
@Timeout(value = 60, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class DisplayNameRaceTests {

    @Autowired
    Users users;
    @Autowired
    SignIns signIns;
    @Autowired
    AppUserRepository repository;
    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    ArchiveService archives;
    @Autowired
    VttCampaigns vttCampaigns;
    @Autowired
    ParticipantRepository participants;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    PlatformTransactionManager transactions;

    private AppUser user;
    /** Another's campaign, and its game master. */
    private SessionInfo campaign;
    private ParticipantPrincipal gm;
    private final String newName = "Strider " + tag();

    private static String tag() {
        return UUID.randomUUID().toString().substring(0, 8);
    }

    private static Actor self(AppUser user) {
        return new Actor(ServerRole.USER, user.getId());
    }

    private AppUser saved(String name) {
        String email = "race-" + tag() + "@example.com";
        AppUser made = new AppUser(email, email, name);
        made.setStatus(UserStatus.APPROVED);
        return repository.save(made);
    }

    @BeforeEach
    void aUserAndACampaign() {
        user = saved("Aragorn " + tag());
        campaign = sessions.create(new CreateSessionRequest("Bree", null), saved("Butterbur " + tag()).getId());
        gm = new ParticipantPrincipal(campaign.participantId(), campaign.sessionId(), Role.GM);
    }

    private void inTransaction(Runnable work) {
        new TransactionTemplate(transactions).executeWithoutResult(_ -> work.run());
    }

    /**
     * Does {@code first} in a transaction and starts {@code second} in another thread, which has to wait for it, before
     * that transaction ends; gives what came of the second.
     */
    private <T> CompletableFuture<T> whileUnderWay(Runnable first, Supplier<T> second) {
        return whileWaiting(first, second, () -> {
        });
    }

    /** As {@link #whileUnderWay}, doing {@code third} while the second waits. */
    private <T> CompletableFuture<T> whileWaiting(Runnable first, Supplier<T> second, Runnable third) {
        AtomicReference<CompletableFuture<T>> waiting = new AtomicReference<>();
        inTransaction(() -> {
            first.run();
            repository.flush();
            CompletableFuture<T> result = inAThread(second);
            waiting.set(result);
            long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
            while (!somebodyWaitsForThisTransaction() && !result.isDone() && System.nanoTime() < end) {
                LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(5));
            }
            assertThat(result).as("the second waits for the first").isNotDone();
            third.run();
        });
        return waiting.get().orTimeout(20, TimeUnit.SECONDS);
    }

    private static <T> CompletableFuture<T> inAThread(Supplier<? extends T> work) {
        CompletableFuture<T> result = new CompletableFuture<>();
        Thread.ofPlatform().start(() -> {
            try {
                result.complete(work.get());
            } catch (Throwable e) {
                result.completeExceptionally(e);
            }
        });
        return result;
    }

    private boolean somebodyWaitsForThisTransaction() {
        return Boolean.TRUE.equals(jdbc.queryForObject("select exists (select 1 from pg_stat_activity"
                + " where pg_backend_pid() = any(pg_blocking_pids(pid)))", Boolean.class));
    }

    /** The user's name in the campaign that {@code comesIn} gives, which they come into while they are renamed. */
    private String nameAfter(Supplier<UUID> comesIn) {
        UUID into = whileUnderWay(() -> users.setDisplayName(self(user), user.getId(), newName), comesIn).join();
        return nameIn(into);
    }

    private String nameIn(UUID sessionId) {
        return participants.findBySessionIdAndUserId(sessionId, user.getId()).orElseThrow().getDisplayName();
    }

    private SessionInfo join(String rejoinKey) {
        return members.join(new JoinSessionRequest(campaign.joinCode(), "Typed", rejoinKey), user.getId()).info();
    }

    @Test
    void whoJoinsWhileTheyAreRenamedHasTheNewName() {
        assertThat(nameAfter(() -> join(null).sessionId())).isEqualTo(newName);
    }

    @Test
    void aGuestWhosePlaceBecomesTheUsersHasTheNewName() {
        String rejoinKey = members.join(new JoinSessionRequest(campaign.joinCode(), "Guest", null), null).info()
                .rejoinKey();

        assertThat(nameAfter(() -> join(rejoinKey).sessionId())).isEqualTo(newName);
    }

    @Test
    void whoMakesACampaignWhileTheyAreRenamedHasTheNewName() {
        assertThat(nameAfter(() -> sessions.create(new CreateSessionRequest("Rivendell", null), user.getId())
                .sessionId())).isEqualTo(newName);
    }

    @Test
    void whomAGameMasterAddsWhileTheyAreRenamedHasTheNewName() {
        assertThat(nameAfter(() -> {
            members.addMember(gm, null, campaign.sessionId(), user.getEmail());
            return campaign.sessionId();
        })).isEqualTo(newName);
    }

    @Test
    void whoIsGivenACampaignWhileTheyAreRenamedHasTheNewName() {
        assertThat(nameAfter(() -> sessions.setOwner(campaign.sessionId(), user.getId()).gameMaster().sessionId()))
                .isEqualTo(newName);
    }

    @Test
    void anOwnerWhoComesIntoTheirCampaignWhileTheyAreRenamedHasTheNewName() {
        sessions.setOwner(campaign.sessionId(), user.getId());
        UUID place = participants.findBySessionIdAndUserId(campaign.sessionId(), user.getId()).orElseThrow().getId();
        inTransaction(() -> participants.delete(participants.findById(place).orElseThrow()));

        assertThat(nameAfter(() -> sessions.gameMasterToEnter(campaign.sessionId(), false, user.getId(),
                Optional.empty()).gameMaster().sessionId())).isEqualTo(newName);
    }

    @Test
    void whoImportsACampaignWhileTheyAreRenamedHasTheNewName() throws IOException {
        ByteArrayOutputStream file = new ByteArrayOutputStream();
        archives.export(campaign.sessionId(), file);

        assertThat(nameAfter(() -> archives.importArchive(new ByteArrayInputStream(file.toByteArray()),
                user.getDisplayName(), user.getId()).sessionId())).isEqualTo(newName);
    }

    /** A map file may take long to import: a new name does not wait for all of it, and the campaign gets it. */
    @Test
    void whoIsRenamedWhileTheirMapFileIsReadHasTheNewName() {
        InputStream file = new FilterInputStream(new ByteArrayInputStream(VttCampaignTests.cellar())) {
            private boolean renamed;

            @Override
            public int read(byte @NonNull [] into, int from, int most) throws IOException {
                if (!renamed) {
                    renamed = true;
                    inAThread(() -> users.setDisplayName(new Actor(ServerRole.ADMIN, UUID.randomUUID()),
                            user.getId(), newName)).orTimeout(10, TimeUnit.SECONDS).join();
                }
                return super.read(into, from, most);
            }
        };

        SessionInfo made = vttCampaigns.create("Cellar.dd2vtt", file, "Typed", user.getId());

        assertThat(made.displayName()).isEqualTo(newName);
        assertThat(nameIn(made.sessionId())).isEqualTo(newName);
    }

    /** Whoever joins has the campaign's turn, for which its others wait: not longer than a rename waits. */
    @Test
    void whoJoinsDoesNotWaitLongForTheirRename() {
        CompletableFuture<SessionInfo> joining = whileWaiting(
                () -> users.setDisplayName(self(user), user.getId(), newName), () -> join(null),
                () -> LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(3500)));

        assertThatThrownBy(joining::join).cause().isInstanceOfSatisfying(ResponseStatusException.class, refused ->
                assertThat(refused.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        assertThat(join(null).displayName()).as("once the rename is over").isEqualTo(newName);
    }

    /** The other way round: the rename waits for the campaign being made, so it finds the user's place there. */
    @Test
    void aRenameFindsThePlaceInACampaignThatWasBeingMade() {
        UUID[] made = new UUID[1];
        whileUnderWay(
                () -> made[0] = sessions.create(new CreateSessionRequest("Rivendell", null), user.getId()).sessionId(),
                () -> {
                    users.setDisplayName(self(user), user.getId(), newName);
                    return members.renameMember(user.getId(), _ -> {
                    });
                }).join();

        assertThat(nameIn(made[0])).isEqualTo(newName);
    }

    /** Each that waits would keep a database connection; an admin's change of the user is not refused for it. */
    @Test
    void aUserHasOneChangeOfTheirNameWaitingAtATime_andAnAdminsIsNotRefusedForIt() {
        List<CompletableFuture<AppUser>> more = new ArrayList<>();
        AtomicReference<CompletableFuture<AppUser>> admins = new AtomicReference<>();

        CompletableFuture<AppUser> first = whileWaiting(() -> users.requireMayReceive(user.getId()),
                () -> users.setDisplayName(self(user), user.getId(), newName), () -> {
                    for (int i = 0; i < 30; i++) {
                        String name = newName + " " + i;
                        more.add(inAThread(() -> users.setDisplayName(self(user), user.getId(), name)));
                    }
                    assertThat(more).allSatisfy(refused -> assertThatThrownBy(() -> refused.get(5, TimeUnit.SECONDS))
                            .cause().isInstanceOfSatisfying(ResponseStatusException.class, e ->
                                    assertThat(e.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS)));
                    admins.set(inAThread(() -> users.setDisplayName(new Actor(ServerRole.ADMIN, UUID.randomUUID()),
                            user.getId(), newName + " the king")));
                });

        assertThat(first.join().getDisplayName()).isEqualTo(newName);
        assertThat(admins.get().orTimeout(20, TimeUnit.SECONDS).join().getDisplayName()).endsWith(" the king");
        assertThat(users.setDisplayName(self(user), user.getId(), newName + " again").getDisplayName())
                .as("once the first is over").isEqualTo(newName + " again");
    }

    /** On the Users page too, where an admin may rename themselves. */
    @Test
    void anAdminHasOneChangeOfTheirOwnNameWaitingAtATime() {
        user.setAdmin(true);
        UUID id = repository.save(user).getId();
        Actor themselves = new Actor(ServerRole.ADMIN, id);
        AtomicReference<CompletableFuture<Object>> more = new AtomicReference<>();

        CompletableFuture<Object> first = whileWaiting(() -> users.requireMayReceive(id),
                () -> users.update(themselves, id, new UpdateUserRequest(null, null, newName, null)), () -> {
                    more.set(inAThread(() -> users.update(themselves, id,
                            new UpdateUserRequest(null, null, newName + " 2", null))));
                    assertThatThrownBy(() -> more.get().get(1, TimeUnit.SECONDS)).cause()
                            .isInstanceOfSatisfying(ResponseStatusException.class, refused ->
                                    assertThat(refused.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
                });

        first.join();
        assertThat(repository.findById(id).orElseThrow().getDisplayName()).isEqualTo(newName);
    }

    /** A change that is refused does not count any more. */
    @Test
    void aUserMayChangeTheirNameAfterOneThatWasTaken() {
        String taken = saved("Gimli " + tag()).getDisplayName();
        assertThatThrownBy(() -> users.setDisplayName(self(user), user.getId(), taken))
                .hasMessageContaining("already");

        assertThat(users.setDisplayName(self(user), user.getId(), newName).getDisplayName()).isEqualTo(newName);
    }

    @Test
    void ofTwoWhoTakeANameAtOnceTheLaterIsToldThatItIsTaken() {
        AppUser other = saved("Boromir " + tag());

        CompletableFuture<AppUser> later = whileUnderWay(
                () -> users.setDisplayName(self(user), user.getId(), newName),
                () -> users.setDisplayName(self(other), other.getId(), newName.toUpperCase()));

        assertThatThrownBy(later::join).cause().isInstanceOfSatisfying(ResponseStatusException.class, refused -> {
            assertThat(refused.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
            assertThat(refused.getReason()).isEqualTo("Someone is called " + newName.toUpperCase() + " already");
        });
        assertThat(repository.findById(other.getId()).orElseThrow().getDisplayName())
                .isEqualTo(other.getDisplayName());
    }

    @Test
    void aNewUserWhoseNameSomebodyTakesAtOnceIsGivenTheNextNumber() {
        String subject = UUID.randomUUID().toString();
        DefaultOAuth2User discord = new DefaultOAuth2User(List.of(), Map.of("id", subject, "username", newName), "id");

        whileUnderWay(() -> users.setDisplayName(self(user), user.getId(), newName), () -> {
            signIns.record(SignInProvider.DISCORD, discord, null);
            return null;
        }).join();

        assertThat(users.userOf(new Account(SignInProvider.DISCORD, subject, null, false, newName)).orElseThrow()
                .getDisplayName()).isEqualTo(newName + " 2");
    }
}
