package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.stream.Collectors;

/** The characters' sheets, by character id (see {@link PlayRepository}). */
@Repository
public class CharacterSheetRepository extends PlayRepository<CharacterSheet> {

    private static final Comparator<CharacterSheet> BY_CHARACTER = Comparator.comparing(CharacterSheet::getCharacterId);

    private final TokenRepository tokens;

    public CharacterSheetRepository(PlayState state, TokenRepository tokens) {
        super(state, Kinds.CHARACTER_SHEET);
        this.tokens = tokens;
    }

    @Override
    public Optional<CharacterSheet> findById(UUID characterId) {
        return findIn(state.campaignOfCharacter(characterId), characterId);
    }

    public List<CharacterSheet> findBySessionId(UUID sessionId) {
        return inCampaign(sessionId, BY_CHARACTER);
    }

    /** The sheet, to change: a change holds the campaign's turn, so nothing else changes it meanwhile. */
    public Optional<CharacterSheet> findForUpdate(UUID characterId) {
        return findById(characterId);
    }

    public List<CharacterSheet> findBySessionIdForUpdate(UUID sessionId) {
        return findBySessionId(sessionId);
    }

    /** Deletes the campaign's sheets whose character has no token left; gives how many. */
    public int deleteOrphans(UUID sessionId) {
        Set<UUID> characters = tokens.findBySessionId(sessionId).stream().map(Token::getCharacterId)
                .collect(Collectors.toSet());
        List<CharacterSheet> orphans = new ArrayList<>(findBySessionId(sessionId));
        orphans.removeIf(sheet -> characters.contains(sheet.getCharacterId()));
        deleteAll(orphans);
        return orphans.size();
    }

    /** How many of the campaign's sheets have a value of each stat: the stat's id, and the count (a long). */
    public List<Object[]> countStatValues(UUID sessionId) {
        Map<UUID, Long> counts = new TreeMap<>();
        for (CharacterSheet sheet : findBySessionId(sessionId)) {
            sheet.getStats().forEach(stat -> counts.merge(stat.getStatId(), 1L, Long::sum));
        }
        return counts.entrySet().stream().map(e -> new Object[]{e.getKey(), e.getValue()}).toList();
    }
}
