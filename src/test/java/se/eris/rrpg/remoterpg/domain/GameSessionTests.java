package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Who owns a campaign: the participant whose user does. */
class GameSessionTests {

    private final UUID owner = UUID.randomUUID();

    @Test
    void theParticipantOfTheOwningUserOwnsIt_noOtherAndNoGuest() {
        GameSession session = new GameSession("Keep", "ABCDEF");
        session.setOwnerUserId(owner);
        Participant ownersGm = member(session, owner);
        Participant other = member(session, UUID.randomUUID());
        Participant guest = member(session, null);

        assertThat(session.isOwnedBy(ownersGm)).isTrue();
        assertThat(session.isOwnedBy(other)).isFalse();
        assertThat(session.isOwnedBy(guest)).isFalse();
    }

    @Test
    void aCampaignNobodySignedInCreatedIsOwnedByNobody_notEvenAGuest() {
        GameSession session = new GameSession("Keep", "ABCDEF");

        assertThat(session.isOwnedBy(member(session, null))).isFalse();
        assertThat(session.isOwnedBy(member(session, owner))).isFalse();
    }

    private static Participant member(GameSession session, UUID userId) {
        Participant participant = new Participant(session.getId(), "Ann", Role.GM);
        participant.setUserId(userId);
        return participant;
    }
}
