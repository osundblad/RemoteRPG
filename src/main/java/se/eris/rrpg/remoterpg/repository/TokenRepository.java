package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

/**
 * The tokens of the campaigns (see {@link MapPlayRepository}). Nothing is locked to change a token: a change to a
 * campaign holds its turn, so nothing else changes it meanwhile.
 */
@Repository
public class TokenRepository extends MapPlayRepository<Token> {

    /** The order they were made in. */
    private static final Comparator<Token> MADE = made(Token::getCreatedAt, Token::getId);

    public TokenRepository(PlayState state) {
        super(state, Kinds.TOKEN);
    }

    public List<Token> findByMapIdOrderByCreatedAt(UUID mapId) {
        return onMap(mapId, MADE);
    }

    public long countByMapIdAndOwnerParticipantId(UUID mapId, UUID ownerParticipantId) {
        return onMap(mapId, MADE).stream().filter(t -> Objects.equals(t.getOwnerParticipantId(), ownerParticipantId))
                .count();
    }

    public List<Token> findByOwnerParticipantId(UUID ownerParticipantId) {
        UUID campaignId = state.campaignOf(Kinds.PARTICIPANT, ownerParticipantId);
        return where(inCampaign(campaignId, MADE), t -> ownerParticipantId.equals(t.getOwnerParticipantId()));
    }

    /** The tokens of a character: the first one's and its copies on other maps. */
    public List<Token> findByCharacterId(UUID characterId) {
        UUID campaignId = state.campaignOfCharacter(characterId);
        return where(inCampaign(campaignId, MADE), t -> characterId.equals(t.getCharacterId()));
    }

    public List<Token> findBySessionId(UUID sessionId) {
        return inCampaign(sessionId, MADE);
    }
}
