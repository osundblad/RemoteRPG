package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.store.CampaignRows;
import se.eris.rrpg.remoterpg.store.Kind;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.Stored;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * A campaign's tokens as {@link TokenDto}s, with their characters' descriptions, by map in the order they were made:
 * worked out once from each committed state of the campaign (see {@link PlayState}) and kept with it. Readers take them
 * from here (a board's snapshot, the sheets a player sees, the PCs on a map, the fog's recalculation); writers load
 * their {@link Token} entities. Within a transaction that changed tokens or sheets, they are as it changed them.
 */
@Service
public class TokenCache {

    /** What is worked out of a campaign: its tokens by map, in order, and its characters' descriptions. */
    private record Campaign(Map<UUID, List<TokenDto>> byMap, Map<UUID, String> descriptions) {
    }

    private static final Campaign NONE = new Campaign(Map.of(), Map.of());
    private static final Set<Kind<?>> READS = Set.of(Kinds.TOKEN, Kinds.CHARACTER_SHEET);
    private static final Set<Kind<?>> SHEETS = Set.of(Kinds.CHARACTER_SHEET);

    private final PlayState state;

    public TokenCache(PlayState state) {
        this.state = state;
    }

    /** The tokens of a map of the campaign, in the order they were made; none for a map or campaign there is none of. */
    public List<TokenDto> onMap(UUID sessionId, UUID mapId) {
        return campaign(state.current(sessionId, READS)).byMap().getOrDefault(mapId, List.of());
    }

    /** The tokens of a map as last committed, whatever the transaction under way changed. */
    public List<TokenDto> committedOnMap(UUID sessionId, UUID mapId) {
        return campaign(state.committed(sessionId)).byMap().getOrDefault(mapId, List.of());
    }

    /** Every token of the campaign, map by map. */
    public List<TokenDto> all(UUID sessionId) {
        return campaign(state.current(sessionId, READS)).byMap().values().stream().flatMap(List::stream).toList();
    }

    /** A token of a map. */
    public Optional<TokenDto> token(UUID sessionId, UUID mapId, UUID tokenId) {
        return onMap(sessionId, mapId).stream().filter(t -> t.id().equals(tokenId)).findFirst();
    }

    /** The description of a character of the campaign ("" for none). */
    public String descriptionOf(UUID sessionId, UUID characterId) {
        return descriptions(state.current(sessionId, SHEETS)).getOrDefault(characterId, "");
    }

    /**
     * A token as a {@link TokenDto}: with the description set on it by the code that changed it in this request, or
     * else its character's.
     */
    public TokenDto dto(Token token) {
        String description = token.getDescription() != null ? token.getDescription()
                : descriptionOf(token.getSessionId(), token.getCharacterId());
        return TokenDto.from(token, description);
    }

    private static Campaign campaign(CampaignRows rows) {
        if (rows == null) {
            return NONE;
        }
        return rows.view(Campaign.class, () -> {
            Map<UUID, String> descriptions = descriptions(rows);
            Map<UUID, List<TokenDto>> byMap = new LinkedHashMap<>();
            rows.all(Kinds.TOKEN).map(Kinds.TOKEN.toEntity())
                    .sorted(Comparator.comparing(Token::getCreatedAt).thenComparing(Token::getId))
                    .forEach(t -> byMap.computeIfAbsent(t.getMapId(), _ -> new ArrayList<>())
                            .add(TokenDto.from(t, descriptions.getOrDefault(t.getCharacterId(), ""))));
            return new Campaign(frozen(byMap), descriptions);
        });
    }

    private static Map<UUID, String> descriptions(CampaignRows rows) {
        if (rows == null) {
            return Map.of();
        }
        return rows.view("descriptions", () -> {
            Map<UUID, String> descriptions = new HashMap<>();
            for (Stored stored : rows.group(Kinds.CHARACTER_SHEET, rows.campaignId())) {
                CharacterSheet sheet = Kinds.CHARACTER_SHEET.toEntity().apply(stored);
                if (!sheet.getDescription().isEmpty()) {
                    descriptions.put(sheet.getCharacterId(), sheet.getDescription());
                }
            }
            return Map.copyOf(descriptions);
        });
    }

    /** Lists by map, none of them to be changed. */
    private static <T> Map<UUID, List<T>> frozen(Map<UUID, List<T>> byMap) {
        Map<UUID, List<T>> frozen = new LinkedHashMap<>();
        byMap.forEach((map, list) -> frozen.put(map, List.copyOf(list)));
        return Collections.unmodifiableMap(frozen);
    }
}
