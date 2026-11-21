package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * A campaign's tokens as they were last saved, read from the database once and kept until one of them, or a
 * description of their characters, changes: each token as a {@link TokenDto} with its character's description, by map
 * in the order they were made. Readers take them from here (a board's snapshot, the sheets a player sees, the PCs on a
 * map, the fog's recalculation); writers keep loading their {@link Token} entities, locked where they need it, as an
 * entity belongs to one transaction and is not shared.
 *
 * <p>Kept in step by {@link BoardCacheListener}, which tells it of every token and description saved or deleted, and by
 * {@link #changed} where the database changes tokens by itself (a map's or campaign's deletion, a state deleted). How
 * it is kept and forgotten is {@link CampaignCache}'s.
 */
@Service
public class TokenCache {

    /** What is kept of a campaign: its tokens by map, in order, and its characters' descriptions. */
    private record Campaign(Map<UUID, List<TokenDto>> byMap, Map<UUID, String> descriptions) {
    }

    private final TokenRepository tokens;
    private final CharacterSheetRepository sheets;
    private final GameSessionRepository sessions;
    private final CampaignCache<Campaign> cache;

    public TokenCache(TokenRepository tokens, CharacterSheetRepository sheets, GameSessionRepository sessions,
                      PlatformTransactionManager transactions) {
        this.tokens = tokens;
        this.sheets = sheets;
        this.sessions = sessions;
        this.cache = new CampaignCache<>(transactions, this::load, new Campaign(Map.of(), Map.of()));
    }

    /** The tokens of a map of the campaign, in the order they were made; none for a map or campaign there is none of. */
    public List<TokenDto> onMap(UUID sessionId, UUID mapId) {
        return cache.get(sessionId).byMap().getOrDefault(mapId, List.of());
    }

    /**
     * The tokens of a map as last committed, kept for the next reader even from a transaction that writes: only for one
     * that changes no tokens (see {@link CampaignCache#committed}).
     */
    public List<TokenDto> committedOnMap(UUID sessionId, UUID mapId) {
        return cache.committed(sessionId).byMap().getOrDefault(mapId, List.of());
    }

    /** Every token of the campaign, map by map. */
    public List<TokenDto> all(UUID sessionId) {
        return cache.get(sessionId).byMap().values().stream().flatMap(List::stream).toList();
    }

    /** A token of a map, as last saved. */
    public Optional<TokenDto> token(UUID sessionId, UUID mapId, UUID tokenId) {
        return onMap(sessionId, mapId).stream().filter(t -> t.id().equals(tokenId)).findFirst();
    }

    /** The description of a character of the campaign, as last saved ("" for none). */
    public String descriptionOf(UUID sessionId, UUID characterId) {
        return cache.get(sessionId).descriptions().getOrDefault(characterId, "");
    }

    /**
     * A token loaded from the database as a {@link TokenDto}: with the description set on it by the code that changed
     * it in this request, or else its character's as last saved.
     */
    public TokenDto dto(Token token) {
        String description = token.getDescription() != null ? token.getDescription()
                : descriptionOf(token.getSessionId(), token.getCharacterId());
        return TokenDto.from(token, description);
    }

    /** Something of the campaign's tokens or descriptions changed: see {@link CampaignCache#changed}. */
    public void changed(UUID sessionId) {
        cache.changed(sessionId);
    }

    /** A deleted campaign: see {@link CampaignCache#deleted}. */
    public void deleted(UUID sessionId) {
        cache.deleted(sessionId);
    }

    /** The campaign's tokens and descriptions from the database; null when there is no such campaign. */
    private Campaign load(UUID sessionId) {
        if (!sessions.existsById(sessionId)) {
            return null;
        }
        Map<UUID, String> descriptions = new HashMap<>();
        for (CharacterSheet sheet : sheets.findBySessionId(sessionId)) {
            if (!sheet.getDescription().isEmpty()) {
                descriptions.put(sheet.getCharacterId(), sheet.getDescription());
            }
        }
        Map<UUID, List<TokenDto>> byMap = new LinkedHashMap<>();
        tokens.findBySessionId(sessionId).stream()
                .sorted(Comparator.comparing(Token::getCreatedAt).thenComparing(Token::getId))
                .forEach(t -> byMap.computeIfAbsent(t.getMapId(), _ -> new ArrayList<>())
                        .add(TokenDto.from(t, descriptions.getOrDefault(t.getCharacterId(), ""))));
        return new Campaign(frozen(byMap), Map.copyOf(descriptions));
    }

    /** Lists by map, none of them to be changed. */
    static <T> Map<UUID, List<T>> frozen(Map<UUID, List<T>> byMap) {
        Map<UUID, List<T>> frozen = new LinkedHashMap<>();
        byMap.forEach((map, list) -> frozen.put(map, List.copyOf(list)));
        return Collections.unmodifiableMap(frozen);
    }

    /** Forgets the campaign as a committed change does, for tests. */
    void forget(UUID sessionId) {
        cache.forget(sessionId);
    }

    /** How many times a campaign was read from the database, for tests. */
    long loads() {
        return cache.loads();
    }

    /** How many campaigns are kept, for tests. */
    int kept() {
        return cache.kept();
    }
}
