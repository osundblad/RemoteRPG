package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Resource;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.ResourceDto;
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
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Stream;

/**
 * A campaign's tokens as {@link TokenDto}s, with their characters' descriptions and the resources everybody sees (see
 * {@link SheetResources#shared}), by map in the order they were made:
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
    private static final Set<Kind<?>> READS = Set.of(Kinds.TOKEN, Kinds.CHARACTER_SHEET, Kinds.GAME_SESSION,
            Kinds.CAMPAIGN_STAT);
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
    public @NonNull List<TokenDto> all(UUID sessionId) {
        return campaign(state.current(sessionId, READS)).byMap().values().stream().flatMap(List::stream).toList();
    }

    /**
     * The PCs on a map by name, one token for each character; on a travel map, where none stand, those in its parties: its
     * own (see {@link PartyPeople}) and the campaign's PCs that a player controls, wherever their tokens are.
     */
    public @NonNull List<TokenDto> pcsOn(GameMap map) {
        Set<UUID> characters = new HashSet<>();
        Stream<TokenDto> elsewhere = map.isTravel()
                ? all(map.getSessionId()).stream().filter(t -> t.ownerParticipantId() != null) : Stream.empty();
        return Stream.concat(onMap(map.getSessionId(), map.getId()).stream(), elsewhere)
                .filter(t -> t.type() == TokenType.PC)
                .sorted(Comparator.comparing(TokenDto::label, String.CASE_INSENSITIVE_ORDER))
                .filter(t -> characters.add(t.characterId()))
                .toList();
    }

    /** A token of a map. */
    public Optional<TokenDto> token(UUID sessionId, UUID mapId, UUID tokenId) {
        return onMap(sessionId, mapId).stream().filter(t -> t.id().equals(tokenId)).findFirst();
    }

    /**
     * The campaign's PC tokens whose resources everybody sees are not as last committed, as they are now, by map: those
     * everybody gets again after the campaign's resources changed.
     */
    public Map<UUID, List<TokenDto>> sharedChanged(UUID sessionId) {
        Map<UUID, TokenDto> before = new HashMap<>();
        campaign(state.committed(sessionId)).byMap().values().forEach(list -> list.forEach(t -> before.put(t.id(), t)));
        Map<UUID, List<TokenDto>> changed = new LinkedHashMap<>();
        campaign(state.current(sessionId, READS)).byMap().forEach((mapId, list) -> list.stream()
                .filter(t -> t.type() == TokenType.PC)
                .filter(t -> before.get(t.id()) == null || !before.get(t.id()).resources().equals(t.resources()))
                .forEach(t -> changed.computeIfAbsent(mapId, _ -> new ArrayList<>()).add(t)));
        return changed;
    }

    /** The description of a character of the campaign ("" for none). */
    public String descriptionOf(UUID sessionId, UUID characterId) {
        return descriptions(state.current(sessionId, SHEETS)).getOrDefault(characterId, "");
    }

    /**
     * A token as a {@link TokenDto}: with the description set on it by the code that changed it in this request, or
     * else its character's. Only its character's sheet is looked up, as many tokens may be changed at once: to go through
     * the campaign's other things for each would take as long as the square of how many they are.
     */
    public TokenDto dto(Token token) {
        UUID sessionId = token.getSessionId();
        CharacterSheet sheet = state.find(Kinds.CHARACTER_SHEET, sessionId, token.getCharacterId()).orElse(null);
        String description = token.getDescription() != null ? token.getDescription()
                : sheet == null ? "" : sheet.getDescription();
        return TokenDto.from(token, description, token.getType() == TokenType.PC ? shared(sessionId, sheet) : List.of());
    }

    /** The resources everybody sees of a PC with this sheet (null: none), as the transaction under way has them. */
    private List<ResourceDto> shared(UUID sessionId, @Nullable CharacterSheet sheet) {
        CampaignRules rules = state.find(Kinds.GAME_SESSION, sessionId, sessionId).map(GameSession::getRules)
                .orElse(CampaignRules.DEFAULT);
        if (rules.resources().stream().noneMatch(Resource::everyone)) {
            return List.of();
        }
        return SheetResources.shared(rules, state.findAll(Kinds.CAMPAIGN_STAT, sessionId, null), sheet, true);
    }

    private static Campaign campaign(@Nullable CampaignRows rows) {
        if (rows == null) {
            return NONE;
        }
        return rows.view(Campaign.class, () -> {
            Map<UUID, String> descriptions = descriptions(rows);
            Map<UUID, List<TokenDto>> byMap = new LinkedHashMap<>();
            rows.all(Kinds.TOKEN).map(Kinds.TOKEN.toEntity())
                    .sorted(Comparator.comparing(Token::getCreatedAt).thenComparing(Token::getId))
                    .forEach(t -> byMap.computeIfAbsent(t.getMapId(), _ -> new ArrayList<>())
                            .add(TokenDto.from(t, descriptions.getOrDefault(t.getCharacterId(), ""),
                                    shared(rows, t.getType(), t.getCharacterId()))));
            return new Campaign(frozen(byMap), descriptions);
        });
    }

    private static Map<UUID, String> descriptions(@Nullable CampaignRows rows) {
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

    /** The resources everybody sees of a character, for a PC token; none for an NPC's. */
    private static List<ResourceDto> shared(@Nullable CampaignRows rows, TokenType type, UUID characterId) {
        if (rows == null || type != TokenType.PC) {
            return List.of();
        }
        Shared shared = rows.view(Shared.class, () -> sharedResources(rows));
        return shared.bySheet().getOrDefault(characterId, shared.sheetless());
    }

    /**
     * The resources everybody sees, worked out as a PC's: of each character with a sheet by its id, and those of a
     * character without one.
     */
    private record Shared(Map<UUID, List<ResourceDto>> bySheet, List<ResourceDto> sheetless) {
    }

    private static @NonNull Shared sharedResources(CampaignRows rows) {
        CampaignRules rules = rows.all(Kinds.GAME_SESSION).map(Kinds.GAME_SESSION.toEntity())
                .map(GameSession::getRules).findFirst().orElse(CampaignRules.DEFAULT);
        if (rules.resources().stream().noneMatch(Resource::everyone)) {
            return new Shared(Map.of(), List.of());
        }
        List<CampaignStat> stats = rows.all(Kinds.CAMPAIGN_STAT).map(Kinds.CAMPAIGN_STAT.toEntity()).toList();
        Map<UUID, List<ResourceDto>> bySheet = new HashMap<>();
        for (Stored stored : rows.group(Kinds.CHARACTER_SHEET, rows.campaignId())) {
            CharacterSheet sheet = Kinds.CHARACTER_SHEET.toEntity().apply(stored);
            bySheet.put(sheet.getCharacterId(), SheetResources.shared(rules, stats, sheet, true));
        }
        return new Shared(Map.copyOf(bySheet), SheetResources.shared(rules, stats, null, true));
    }

    /** Lists by map, none of them to be changed. */
    private static <T> @NonNull Map<UUID, List<T>> frozen(Map<UUID, List<T>> byMap) {
        Map<UUID, List<T>> frozen = new LinkedHashMap<>();
        byMap.forEach((map, list) -> frozen.put(map, List.copyOf(list)));
        return Collections.unmodifiableMap(frozen);
    }
}
