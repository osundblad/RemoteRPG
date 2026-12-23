package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.ParticipantDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** Coming back as the same participant, and with it the same PC tokens. */
@ApplicationTest
class RejoinTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    AppUserRepository appUsers;
    @Autowired
    ParticipantRepository participants;

    SessionInfo gmInfo;
    ParticipantPrincipal gm;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        gmInfo = sessions.create(new CreateSessionRequest("Campaign", "GM"), null);
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = board(snapshots, gm, sessionId).maps().getFirst().id();
    }

    private SessionInfo join(String name, String key) {
        return members.join(new JoinSessionRequest(gmInfo.joinCode(), name, key), null).info();
    }

    /** A full campaign takes no new player, but those in it still come back with their keys. */
    @Test
    void aFullCampaignTakesNoNewPlayers_butTheOnesInItComeBack() {
        SessionInfo alice = join("Alice", null);
        for (int i = 2; i < CampaignMembers.MAX_PARTICIPANTS; i++) { // the GM and Alice are two
            join("Player " + i, null);
        }

        refused(() -> join("One too many", null), HttpStatus.BAD_REQUEST, "the most it can have");
        assertThat(join("Alice", alice.rejoinKey()).participantId()).isEqualTo(alice.participantId());
    }

    /**
     * A guest's place is taken over when a signed-in user comes back with its key: it is theirs from then on, and the
     * join says so (the logins of the place made before work no more). Nothing else is a takeover: the guest coming
     * back as a guest, the user coming back to their own place, a user joining as a new player.
     */
    @Test
    void aGuestsPlaceIsTakenOverOnlyByAUserComingBackWithItsKey() {
        AppUser ulla = appUsers.save(new AppUser("ulla-" + sessionId + "@example.com", "Ulla", "Ulla " + sessionId));
        AppUser vera = appUsers.save(new AppUser("vera-" + sessionId + "@example.com", "Vera", "Vera " + sessionId));
        CampaignMembers.JoinResult guest = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Ulla", null), null);
        String key = guest.info().rejoinKey();
        assertThat(guest.takenOver()).isFalse();
        assertThat(members.join(new JoinSessionRequest(gmInfo.joinCode(), "Ulla", key), null).takenOver())
                .as("the guest, back as a guest").isFalse();

        CampaignMembers.JoinResult taken = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Ulla", key),
                ulla.getId());
        assertThat(taken.takenOver()).isTrue();
        assertThat(taken.info().participantId()).isEqualTo(guest.info().participantId());
        assertThat(members.join(new JoinSessionRequest(gmInfo.joinCode(), "Ulla", key), ulla.getId()).takenOver())
                .as("hers, back again").isFalse();
        assertThat(members.join(new JoinSessionRequest(gmInfo.joinCode(), "Vera", null), vera.getId()).takenOver())
                .as("a new player").isFalse();
    }

    @Test
    void everyoneGetsTheirOwnSecretKey() {
        SessionInfo alice = join("Alice", null);
        SessionInfo bob = join("Bob", null);

        assertThat(gmInfo.rejoinKey()).hasSize(64);
        assertThat(alice.rejoinKey()).hasSize(64).isNotEqualTo(bob.rejoinKey()).isNotEqualTo(gmInfo.rejoinKey());
        // Only its hash is kept, so the server cannot hand it out again later
        assertThat(sessions.me(new ParticipantPrincipal(alice.participantId(), sessionId, Role.PLAYER)).rejoinKey())
                .isNull();
    }

    @Test
    void aReturningPlayerIsTheSameParticipantAndKeepsTheirPcs() {
        SessionInfo alice = join("Alice", null);
        UUID pc = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.PC, "Aria", null, 10, 10, "#ff0000", alice.participantId(), null)).token().id();

        SessionInfo again = join("Alice", alice.rejoinKey());

        assertThat(again.participantId()).isEqualTo(alice.participantId());
        assertThat(again.role()).isEqualTo(Role.PLAYER);
        assertThat(again.rejoinKey()).isEqualTo(alice.rejoinKey());
        assertThat(board(snapshots, gm, sessionId).participants()).hasSize(2); // GM and Alice, no duplicate
        var principal = new ParticipantPrincipal(again.participantId(), sessionId, Role.PLAYER);
        tokenCommands.moveToken(principal, sessionId, mapId, Dtos.moveToken(pc, 20, 20, true)); // still hers
    }

    @Test
    void aReturningPlayerCanPickAnotherName() {
        SessionInfo alice = join("Alice", null);

        join("Alicia", alice.rejoinKey());

        assertThat(board(snapshots, gm, sessionId).participants()).extracting(ParticipantDto::displayName)
                .containsExactly("GM", "Alicia");
    }

    @Test
    void anUnknownKeyJustMakesANewPlayer() {
        SessionInfo alice = join("Alice", null);

        SessionInfo stranger = join("Mallory", "0".repeat(64));
        SessionInfo blank = join("Blank", " ");

        assertThat(stranger.participantId()).isNotEqualTo(alice.participantId());
        assertThat(blank.participantId()).isNotEqualTo(alice.participantId());
        assertThat(board(snapshots, gm, sessionId).participants()).hasSize(4);
    }

    @Test
    void aKeyOnlyWorksInItsOwnCampaign() {
        SessionInfo alice = join("Alice", null);
        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "GM2"), null);

        SessionInfo joined = members.join(new JoinSessionRequest(other.joinCode(), "Alice", alice.rejoinKey()), null)
                .info();

        assertThat(joined.sessionId()).isEqualTo(other.sessionId());
        assertThat(joined.participantId()).isNotEqualTo(alice.participantId());
    }

    @Test
    void theGmCanComeBackAsGmToo() {
        SessionInfo again = join("Gwen", gmInfo.rejoinKey());

        assertThat(again.participantId()).isEqualTo(gmInfo.participantId());
        assertThat(again.role()).isEqualTo(Role.GM);
        assertThat(again.joinCode()).isEqualTo(gmInfo.joinCode());
    }

    @Test
    void keysAreNeverShownToOtherParticipants() {
        SessionInfo alice = join("Alice", null);
        var aliceAsPrincipal = new ParticipantPrincipal(alice.participantId(), sessionId, Role.PLAYER);

        assertThat(board(snapshots, aliceAsPrincipal, sessionId).participants().toString())
                .doesNotContain(alice.rejoinKey()).doesNotContain(gmInfo.rejoinKey());
    }

    @Test
    void aParticipantCanFetchOnlyTheirOwnKeyWhileTheGmCanFetchAny() {
        SessionInfo alice = join("Alice", null);
        SessionInfo bob = join("Bob", null);
        var aliceAsPrincipal = new ParticipantPrincipal(alice.participantId(), sessionId, Role.PLAYER);
        var bobAsPrincipal = new ParticipantPrincipal(bob.participantId(), sessionId, Role.PLAYER);

        // The GM may get a new key for any participant, their own included: the earlier one stops working.
        String forAlice = members.rejoinKeyOf(gm, null, sessionId, alice.participantId()).rejoinKey();
        assertThat(forAlice).hasSize(64).isNotEqualTo(alice.rejoinKey());
        assertThat(join("Alice", alice.rejoinKey()).participantId()).isNotEqualTo(alice.participantId());
        assertThat(join("Alice", forAlice).participantId()).isEqualTo(alice.participantId());
        assertThat(members.rejoinKeyOf(gm, null, sessionId, gmInfo.participantId()).rejoinKey())
                .hasSize(64).isNotEqualTo(gmInfo.rejoinKey());
        // A player may get their own, so they can save their own rejoin link.
        String own = members.rejoinKeyOf(aliceAsPrincipal, null, sessionId, alice.participantId()).rejoinKey();
        assertThat(join("Alice", own).participantId()).isEqualTo(alice.participantId());
        // The response carries the join code so the client can build a full link.
        assertThat(members.rejoinKeyOf(aliceAsPrincipal, null, sessionId, alice.participantId()).joinCode())
                .isEqualTo(gmInfo.joinCode());

        // ...but not another participant's.
        refused(() -> members.rejoinKeyOf(bobAsPrincipal, null, sessionId, alice.participantId()),
                HttpStatus.FORBIDDEN, "Only the game master");
        refused(() -> members.rejoinKeyOf(gm, null, sessionId, UUID.randomUUID()),
                HttpStatus.NOT_FOUND, "Participant not found");

        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "GM2"), null);
        var otherGm = new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM);
        refused(() -> members.rejoinKeyOf(otherGm, null, sessionId, alice.participantId()),
                HttpStatus.FORBIDDEN, "Not a participant");
        refused(() -> members.rejoinKeyOf(otherGm, null, other.sessionId(), alice.participantId()),
                HttpStatus.NOT_FOUND, "Participant not found");
    }

    /**
     * Another game master's key (a guest game master, from a campaign made before accounts), with which whoever comes
     * in can make the place theirs, is given only to the owner, who alone removes a game master; a co-GM gets their
     * own.
     */
    @Test
    void anotherGameMastersKeyIsGivenOnlyToTheOwner() {
        AppUser olga = appUsers.save(new AppUser("olga-" + sessionId + "@example.com", "Olga", "Olga " + sessionId));
        SessionInfo owned = sessions.create(new CreateSessionRequest("Owned", "Olga"), olga.getId());
        ParticipantPrincipal owner = new ParticipantPrincipal(owned.participantId(), owned.sessionId(), Role.GM);
        SessionInfo ulla = members.join(new JoinSessionRequest(owned.joinCode(), "Ulla", null), null).info();
        SessionInfo carl = members.join(new JoinSessionRequest(owned.joinCode(), "Carl", null), null).info();
        for (UUID guest : List.of(ulla.participantId(), carl.participantId())) {
            Participant gameMaster = participants.findById(guest).orElseThrow();
            gameMaster.setRole(Role.GM);
            participants.save(gameMaster);
        }
        ParticipantPrincipal coGm = new ParticipantPrincipal(carl.participantId(), owned.sessionId(), Role.GM);

        refused(() -> members.rejoinKeyOf(coGm, null, owned.sessionId(), ulla.participantId()), HttpStatus.FORBIDDEN,
                "Only the campaign's owner");
        assertThat(members.rejoinKeyOf(coGm, null, owned.sessionId(), carl.participantId()).rejoinKey()).hasSize(64);
        assertThat(members.rejoinKeyOf(owner, olga.getId(), owned.sessionId(), ulla.participantId())
                .rejoinKey()).hasSize(64);
    }

    /** Only a hash is kept: what is stored cannot be used to come back, and the key that was handed out still can. */
    @Test
    void theDatabaseKeepsOnlyAHashOfEachKey() {
        SessionInfo alice = join("Alice", null);

        String stored = jdbc.queryForObject("select rejoin_key_hash from participant where id = ?", String.class,
                alice.participantId());

        assertThat(stored).hasSize(64).isNotEqualTo(alice.rejoinKey()).isEqualTo(Participant.hashOf(alice.rejoinKey()));
        assertThat(join("Alice", stored).participantId()).isNotEqualTo(alice.participantId());
        assertThat(join("Alice", alice.rejoinKey()).participantId()).isEqualTo(alice.participantId());
    }

    /** The keys handed out before only hashes were kept still work: the migration hashed them as Java does. */
    @Test
    void theMigrationHashesKeysAsTheServerDoes() {
        String key = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

        String hashedInTheDatabase = jdbc.queryForObject("select encode(sha256(convert_to(?, 'UTF8')), 'hex')",
                String.class, key);

        assertThat(hashedInTheDatabase).isEqualTo(Participant.hashOf(key));
    }
}
