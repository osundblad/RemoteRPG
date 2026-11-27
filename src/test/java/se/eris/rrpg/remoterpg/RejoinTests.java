package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.ParticipantDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Coming back as the same participant, and with it the same PC tokens. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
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

    SessionInfo gmInfo;
    ParticipantPrincipal gm;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        gmInfo = sessions.create(new CreateSessionRequest("Campaign", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
    }

    private SessionInfo join(String name, String key) {
        return members.join(new JoinSessionRequest(gmInfo.joinCode(), name, key)).info();
    }

    /** A full campaign takes no new player, but those in it still come back with their keys. */
    @Test
    void aFullCampaignTakesNoNewPlayers_butTheOnesInItComeBack() {
        SessionInfo alice = join("Alice", null);
        for (int i = 2; i < CampaignMembers.MAX_PARTICIPANTS; i++) { // the GM and Alice are two
            join("Player " + i, null);
        }

        assertThatThrownBy(() -> join("One too many", null))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("the most it can have");
        assertThat(join("Alice", alice.rejoinKey()).participantId()).isEqualTo(alice.participantId());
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
                new AddTokenCommand(TokenType.PC, "Aria", null, 10, 10, "#ff0000", alice.participantId(), null)).token().id();

        SessionInfo again = join("Alice", alice.rejoinKey());

        assertThat(again.participantId()).isEqualTo(alice.participantId());
        assertThat(again.role()).isEqualTo(Role.PLAYER);
        assertThat(again.rejoinKey()).isEqualTo(alice.rejoinKey());
        assertThat(snapshots.snapshot(gm, sessionId).participants()).hasSize(2); // GM and Alice, no duplicate
        var principal = new ParticipantPrincipal(again.participantId(), sessionId, Role.PLAYER);
        tokenCommands.moveToken(principal, sessionId, mapId, new MoveTokenCommand(pc, 20, 20, true)); // still hers
    }

    @Test
    void aReturningPlayerCanPickAnotherName() {
        SessionInfo alice = join("Alice", null);

        join("Alicia", alice.rejoinKey());

        assertThat(snapshots.snapshot(gm, sessionId).participants()).extracting(ParticipantDto::displayName)
                .containsExactly("GM", "Alicia");
    }

    @Test
    void anUnknownKeyJustMakesANewPlayer() {
        SessionInfo alice = join("Alice", null);

        SessionInfo stranger = join("Mallory", "0".repeat(64));
        SessionInfo blank = join("Blank", " ");

        assertThat(stranger.participantId()).isNotEqualTo(alice.participantId());
        assertThat(blank.participantId()).isNotEqualTo(alice.participantId());
        assertThat(snapshots.snapshot(gm, sessionId).participants()).hasSize(4);
    }

    @Test
    void aKeyOnlyWorksInItsOwnCampaign() {
        SessionInfo alice = join("Alice", null);
        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "GM2"));

        SessionInfo joined = members.join(new JoinSessionRequest(other.joinCode(), "Alice", alice.rejoinKey())).info();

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

        assertThat(snapshots.snapshot(aliceAsPrincipal, sessionId).participants().toString())
                .doesNotContain(alice.rejoinKey()).doesNotContain(gmInfo.rejoinKey());
    }

    @Test
    void aParticipantCanFetchOnlyTheirOwnKeyWhileTheGmCanFetchAny() {
        SessionInfo alice = join("Alice", null);
        SessionInfo bob = join("Bob", null);
        var aliceAsPrincipal = new ParticipantPrincipal(alice.participantId(), sessionId, Role.PLAYER);
        var bobAsPrincipal = new ParticipantPrincipal(bob.participantId(), sessionId, Role.PLAYER);

        // The GM may get a new key for any participant, their own included: the earlier one stops working.
        String forAlice = members.rejoinKeyOf(gm, sessionId, alice.participantId()).rejoinKey();
        assertThat(forAlice).hasSize(64).isNotEqualTo(alice.rejoinKey());
        assertThat(join("Alice", alice.rejoinKey()).participantId()).isNotEqualTo(alice.participantId());
        assertThat(join("Alice", forAlice).participantId()).isEqualTo(alice.participantId());
        assertThat(members.rejoinKeyOf(gm, sessionId, gmInfo.participantId()).rejoinKey())
                .hasSize(64).isNotEqualTo(gmInfo.rejoinKey());
        // A player may get their own, so they can save their own rejoin link.
        String own = members.rejoinKeyOf(aliceAsPrincipal, sessionId, alice.participantId()).rejoinKey();
        assertThat(join("Alice", own).participantId()).isEqualTo(alice.participantId());
        // The response carries the join code so the client can build a full link.
        assertThat(members.rejoinKeyOf(aliceAsPrincipal, sessionId, alice.participantId()).joinCode())
                .isEqualTo(gmInfo.joinCode());

        // ...but not another participant's.
        assertThatThrownBy(() -> members.rejoinKeyOf(bobAsPrincipal, sessionId, alice.participantId()))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> members.rejoinKeyOf(gm, sessionId, UUID.randomUUID()))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");

        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "GM2"));
        var otherGm = new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM);
        assertThatThrownBy(() -> members.rejoinKeyOf(otherGm, sessionId, alice.participantId()))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> members.rejoinKeyOf(otherGm, other.sessionId(), alice.participantId()))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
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
