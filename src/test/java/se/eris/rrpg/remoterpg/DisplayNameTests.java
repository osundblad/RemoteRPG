package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.UpdateUserRequest;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.DisplayNameKeyCheck;
import se.eris.rrpg.remoterpg.service.DisplayNames;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.service.Users.Account;
import se.eris.rrpg.remoterpg.service.Users.Actor;
import se.eris.rrpg.remoterpg.service.Users.ServerRole;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import se.eris.rrpg.remoterpg.store.StoreProbe;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** The names users are shown by, and guests' names (see AccessControl.md). */
@ApplicationTest
class DisplayNameTests {

    @Autowired
    Users users;
    @Autowired
    AppUserRepository repository;
    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;
    @Autowired
    ParticipantRepository participants;
    @Autowired
    CampaignOrder order;
    @Autowired
    CountedSql.Counter sql;
    @Autowired
    DisplayNameKeyCheck keyCheck;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    PlatformTransactionManager transactions;

    private static String tag() {
        return UUID.randomUUID().toString().substring(0, 8);
    }

    private AppUser signIn(String name) {
        Account account = new Account(SignInProvider.DISCORD, UUID.randomUUID().toString(), null, false, name);
        users.signedIn(account, null);
        return users.userOf(account).orElseThrow();
    }

    private static HttpStatus status(Throwable e) {
        return HttpStatus.valueOf(((ResponseStatusException) e).getStatusCode().value());
    }

    private static Actor self(AppUser user) {
        return new Actor(ServerRole.USER, user.getId());
    }

    @Test
    void aNewUserIsCalledWhatTheProviderGave_numberedWhenTaken() {
        String name = "Bilbo " + tag();

        assertThat(signIn("  " + name + " ").getDisplayName()).isEqualTo(name);
        assertThat(signIn(name.toUpperCase()).getDisplayName()).isEqualTo(name.toUpperCase() + " 2");
        assertThat(signIn(name).getDisplayName()).isEqualTo(name + " 3");
    }

    @Test
    void aNewUsersNameFromTheProviderIsCleanedAsAnyName() {
        String name = "Gandalf " + tag();

        assertThat(signIn(name).getDisplayName()).isEqualTo(name);
        // An invisible mark after it is no other name, and turned text no way past the rule on admins' names
        assertThat(signIn(name + "\u200E").getDisplayName()).isEqualTo(name + " 2");
        assertThat(signIn("\u202Enimda " + tag()).getDisplayName()).doesNotContain("\u202E").startsWith("nimda ");
        assertThat(signIn("\u200B").getDisplayName()).startsWith("Player");
    }

    /** A provider's name loses its emoji: nobody's name holds one, so that none passes for the admin's shield. */
    @Test
    void aNewUsersNameFromTheProviderLosesItsEmoji() {
        String name = "Frodo " + tag();

        assertThat(signIn("\uD83D\uDEE1\uFE0F " + name + " \u2705").getDisplayName()).isEqualTo(name);
        assertThat(signIn("\uD83D\uDE00").getDisplayName()).startsWith("Player");
    }

    /** Nobody gives themselves a name with an emoji, an admin neither. */
    @Test
    void aNameWithAnEmojiIsRefused_anAdminsToo() {
        AppUser user = signIn("Sam " + tag());

        refused(() -> users.setDisplayName(self(user), user.getId(), "Sam \uD83D\uDEE1"), HttpStatus.BAD_REQUEST,
                "Names can't have emoji");
        refused(() -> users.setDisplayName(new Actor(ServerRole.ADMIN, user.getId()), user.getId(), "Sam \u2714"),
                HttpStatus.BAD_REQUEST, "Names can't have emoji");
    }

    /** The name is judged as it is kept, cut to the longest a name may be, and never cut inside a character. */
    @Test
    void aNewUsersLongNameIsJudgedAsItIsKept() {
        assertThat(signIn("x".repeat(44) + " staffan").getDisplayName()).startsWith("Player");
        String name = tag() + "x".repeat(41);
        assertThat(signIn(name + "\uD83D\uDE00").getDisplayName()).isEqualTo(name);
    }

    @Test
    void aNewUserIsNotCalledLikeAnAdmin_unlessTheyAreASuperadmin() {
        assertThat(signIn("Admin " + tag()).getDisplayName()).startsWith("Player");

        // A superadmin of their own, signing in for the first time only here.
        Account head = Account.google(UUID.randomUUID().toString(), "first.head@example.com", true, "Admin Head");
        users.signedIn(head, null);
        assertThat(users.userOf(head).orElseThrow().getDisplayName()).isEqualTo("Admin Head");
    }

    @Test
    void aUserChangesTheirOwnName_trimmed() {
        AppUser user = signIn("Frodo " + tag());
        String name = "Mr Underhill " + tag();

        assertThat(users.setDisplayName(self(user), user.getId(), "  " + name + "  ").getDisplayName())
                .isEqualTo(name);
    }

    @Test
    void namesAreUniqueIgnoringCase() {
        AppUser sam = signIn("Sam " + tag());
        AppUser other = signIn("Other " + tag());

        assertThatThrownBy(() -> users.setDisplayName(self(other), other.getId(), sam.getDisplayName().toUpperCase()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.CONFLICT));
        // Changing the case of one's own name is fine.
        assertThat(users.setDisplayName(self(sam), sam.getId(), sam.getDisplayName().toLowerCase()).getDisplayName())
                .isEqualTo(sam.getDisplayName().toLowerCase());
    }

    @Test
    void onlyAnAdminChangesSomeoneElsesName() {
        AppUser merry = signIn("Merry " + tag());
        AppUser pippin = signIn("Pippin " + tag());

        assertThatThrownBy(() -> users.setDisplayName(self(pippin), merry.getId(), "Fool " + tag()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        String name = "Meriadoc " + tag();
        assertThat(users.update(new Actor(ServerRole.SUPERADMIN, null), merry.getId(),
                new UpdateUserRequest(null, null, name, null)).displayName()).isEqualTo(name);
    }

    /** An admin renames users and themselves; a superadmin also admins, but no other superadmin. */
    @Test
    void whoRenamesWhomGoesByTheirRoles() {
        AppUser user = signIn("Bilbo " + tag());
        AppUser admin = anAdmin("Elrond ");
        AppUser otherAdmin = anAdmin("Cirdan ");
        AppUser superadmin = aSuperadmin("head@example.com");
        AppUser otherSuperadmin = aSuperadmin("root@example.com");
        Actor asAdmin = new Actor(ServerRole.ADMIN, admin.getId());
        Actor asSuperadmin = new Actor(ServerRole.SUPERADMIN, superadmin.getId());

        assertRenames(asAdmin, user);
        assertRenames(asAdmin, admin);
        refusedToRename(asAdmin, otherAdmin, "Only a superadmin can rename another admin");
        refusedToRename(asAdmin, superadmin, "Only a superadmin themselves can change their name");

        assertRenames(asSuperadmin, user);
        assertRenames(asSuperadmin, otherAdmin);
        assertRenames(asSuperadmin, superadmin);
        refusedToRename(asSuperadmin, otherSuperadmin, "Only a superadmin themselves can change their name");
    }

    private AppUser anAdmin(String name) {
        AppUser admin = signIn(name + tag());
        admin.setStatus(UserStatus.APPROVED);
        admin.setAdmin(true);
        return repository.save(admin);
    }

    private AppUser aSuperadmin(String email) {
        Account account = Account.google(UUID.randomUUID().toString(), email, true, "Head");
        users.signedIn(account, null);
        return users.userOf(account).orElseThrow();
    }

    private void assertRenames(Actor actor, AppUser user) {
        String name = "Renamed " + tag();
        assertThat(users.update(actor, user.getId(), new UpdateUserRequest(null, null, name, null)).displayName())
                .isEqualTo(name);
    }

    private void refusedToRename(Actor actor, AppUser user, String why) {
        String before = repository.findById(user.getId()).orElseThrow().getDisplayName();
        refused(() -> users.update(actor, user.getId(), new UpdateUserRequest(null, null, "Fool " + tag(), null)),
                HttpStatus.FORBIDDEN, why);
        assertThat(repository.findById(user.getId()).orElseThrow().getDisplayName()).isEqualTo(before);
    }

    @Test
    void namesThatLookLikeAnAdminsAreOnlyForAdmins() {
        AppUser user = signIn("Gollum " + tag());
        assertThatThrownBy(() -> users.setDisplayName(self(user), user.getId(), "4dm1n " + tag()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
        // Not even an admin can give a non-admin such a name.
        assertThatThrownBy(() -> users.setDisplayName(new Actor(ServerRole.SUPERADMIN, null), user.getId(),
                "Admin " + tag()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));

        AppUser admin = signIn("Elrond " + tag());
        admin.setStatus(UserStatus.APPROVED);
        admin.setAdmin(true);
        repository.save(admin);
        String name = "Admin Elrond " + tag();
        assertThat(users.setDisplayName(self(admin), admin.getId(), name).getDisplayName()).isEqualTo(name);
    }

    /**
     * A name that shows as another's is taken: composed or not, with a no-break space or two spaces, with a joiner
     * left out, in another case or in full-width letters.
     */
    @ParameterizedTest
    @ValueSource(strings = {"Zoe\u0308 %s", "Zo\u00EB\u00A0%s", "Zo\u00EB  %s", "Zo\u200D\u00EB %s", "ZO\u00CB %s",
            "\uFF3Ao\u00EB %s"})
    void aNameThatShowsAsAnothersIsTaken(String alike) {
        String tag = tag();
        signIn("Zo\u00EB " + tag);
        AppUser other = signIn("Other " + tag());

        assertThatThrownBy(() -> users.setDisplayName(self(other), other.getId(), alike.formatted(tag)))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.CONFLICT));
    }

    @Test
    void aNameIsKeptTidied() {
        AppUser user = signIn("Bombadil " + tag());
        String tag = tag();

        AppUser renamed = users.setDisplayName(self(user), user.getId(),
                " Ol\u200Dle\u00A0\u00A0" + tag + "\u202E ");

        assertThat(renamed.getDisplayName()).isEqualTo("Olle " + tag);
        assertThat(repository.findById(user.getId()).orElseThrow().getDisplayNameKey()).isEqualTo("olle " + tag);
    }

    /** An invisible character inside a word hides no admin's word, from a user or from the provider's name. */
    @Test
    void anInvisibleCharacterHidesNoAdminsWord() {
        AppUser user = signIn("Beorn " + tag());

        assertThatThrownBy(() -> users.setDisplayName(self(user), user.getId(), "st\u200Daff " + tag()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
        assertThat(signIn("R\u00F8\u200Cot " + tag()).getDisplayName()).startsWith("Player");
    }

    @Test
    void aNewUserWhoseNameShowsAsAnothersIsNumbered() {
        String tag = tag();
        signIn("Zo\u00EB " + tag);

        assertThat(signIn("Zoe\u0308\u00A0" + tag).getDisplayName()).isEqualTo("Zo\u00EB " + tag + " 2");
    }

    /** The numbers taken are asked about at once, not one query for each. */
    @Test
    void aNewUsersFreeNumberIsFoundInOneQuery() {
        String name = "Quentin " + tag();
        repository.save(new AppUser(null, name, name));
        for (int n = 2; n <= 5; n++) {
            repository.save(new AppUser(null, name, name + " " + n));
        }
        sql.clear();

        AppUser user = signIn(name);

        assertThat(user.getDisplayName()).isEqualTo(name + " 6");
        assertThat(sql.statements()).filteredOn(statement -> statement.contains("display_name_key in")).hasSize(1);
    }

    /** Each campaign's event is published in the campaign's turn, so it goes out in the order of its changes. */
    @Test
    void aSignedInUserIsNotAskedForANameInCampaigns_andARenameFollowsThem_publishedInEachCampaignsTurn() {
        AppUser gm = signIn("Gandalf " + tag());
        AppUser player = signIn("Aragorn " + tag());

        SessionInfo campaign = sessions.create(new CreateSessionRequest("Fellowship", null), gm.getId());
        SessionInfo joined = members.join(new JoinSessionRequest(campaign.joinCode(), "typed, ignored", null),
                player.getId()).info();
        assertThat(campaign.displayName()).isEqualTo(gm.getDisplayName());
        assertThat(joined.displayName()).isEqualTo(player.getDisplayName());

        String name = "Strider " + tag();
        users.setDisplayName(self(player), player.getId(), name);
        List<Boolean> inTurn = new ArrayList<>();
        var changes = members.renameMember(player.getId(),
                change -> inTurn.add(StoreProbe.turnTaken(order, change.sessionId())));

        assertThat(inTurn).containsExactly(true);
        assertThat(StoreProbe.turnTaken(order, campaign.sessionId())).isFalse();
        assertThat(changes).singleElement().satisfies(change -> {
            assertThat(change.sessionId()).isEqualTo(campaign.sessionId());
            assertThat(change.event().type()).isEqualTo(EventType.PARTICIPANT_UPDATED);
            assertThat(change.event().participant().displayName()).isEqualTo(name);
        });
        assertThat(participants.findById(joined.participantId()).orElseThrow().getDisplayName()).isEqualTo(name);
    }

    /** An admin's rename whose campaigns come after the user's own: they get the name saved last, not the admin's. */
    @Test
    void aRenameThatReachesTheCampaignsLateGivesThemTheNameTheAccountHasNow() {
        AppUser user = signIn("Peregrin " + tag());
        SessionInfo campaign = sessions.create(new CreateSessionRequest("Late", null), user.getId());
        String own = "Pippin " + tag();
        users.update(new Actor(ServerRole.ADMIN, null), user.getId(),
                new UpdateUserRequest(null, null, "Took " + tag(), null));
        users.setDisplayName(self(user), user.getId(), own);

        var late = members.renameMember(user.getId(), _ -> { });

        assertThat(late).singleElement().satisfies(change ->
                assertThat(change.event().participant().displayName()).isEqualTo(own));
        assertThat(participants.findById(campaign.participantId()).orElseThrow().getDisplayName()).isEqualTo(own);
    }

    @Test
    void aGmAddsAUserUnderTheirDisplayName() {
        AppUser gm = signIn("Galadriel " + tag());
        AppUser added = signIn("Celeborn " + tag());
        added.setEmail("celeborn-" + tag() + "@example.com");
        repository.save(added);
        SessionInfo campaign = sessions.create(new CreateSessionRequest("Lothlórien", null), gm.getId());

        var event = members.addMember(new ParticipantPrincipal(campaign.participantId(), campaign.sessionId(),
                campaign.role()), null, campaign.sessionId(), added.getEmail());

        assertThat(event.participant().displayName()).isEqualTo(added.getDisplayName());
    }

    @Test
    void aGuestsNameIsTrimmed_andNeverLooksLikeAnAdmins() {
        SessionInfo campaign = sessions.create(new CreateSessionRequest("Guests", "  Host  "), null);
        assertThat(campaign.displayName()).isEqualTo("Host");

        assertThatThrownBy(() -> members.join(new JoinSessionRequest(campaign.joinCode(), "Moderator", null), null))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
        assertThatThrownBy(() -> sessions.create(new CreateSessionRequest("Fake", "a d m i n"), null))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
        assertThatThrownBy(() -> members.join(new JoinSessionRequest(campaign.joinCode(), "   ", null), null))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
    }

    /**
     * A stored key that is not what the name makes now (as a JDK with another Unicode version would leave it) is
     * found at startup and logged with the user's id, never their name; nothing is changed.
     */
    @Test
    @ExtendWith(OutputCaptureExtension.class)
    void aStoredKeyThatIsNotWhatTheNameMakesIsReportedByTheUsersId(CapturedOutput output) {
        String name = "Radagast " + tag();
        AppUser user = signIn(name);
        storeKey(user, "stale " + tag());
        try {
            assertThat(keyCheck.staleKeys()).containsExactly(user.getId());

            keyCheck.checkStoredKeys();

            assertThat(output.getAll().lines().filter(line -> line.contains("Stored display name keys")))
                    .singleElement().asString().contains("WARN").contains(": 1, users [" + user.getId() + "]")
                    .doesNotContain(name);
            assertThat(repository.findById(user.getId()).orElseThrow().getDisplayNameKey()).startsWith("stale ");
        } finally {
            storeKey(user, DisplayNames.key(name));
        }
        assertThat(keyCheck.staleKeys()).isEmpty();
    }

    /** Stores the key with the user's name, as the database would keep it, whatever the name makes. */
    private void storeKey(AppUser user, String key) {
        new TransactionTemplate(transactions).executeWithoutResult(_ -> jdbc.update(
                "UPDATE app_user SET display_name_key = ? WHERE id = ?", key, user.getId()));
    }
}
