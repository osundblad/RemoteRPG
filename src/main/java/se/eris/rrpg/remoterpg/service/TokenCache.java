package se.eris.rrpg.remoterpg.service;

import org.springframework.core.Ordered;
import org.springframework.stereotype.Service;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;

import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.atomic.AtomicLong;

/**
 * A campaign's tokens as they were last saved, read from the database once and kept until one of them, or a
 * description of their characters, changes: each token as a {@link TokenDto} with its character's description, by map
 * in the order they were made. Readers take them from here (a board's snapshot, the sheets a player sees, the PCs on a
 * map); writers keep loading their {@link Token} entities, locked where they need it, as an entity belongs to one
 * transaction and is not shared.
 *
 * <p>Kept in step by {@link TokenCacheListener}, which tells it of every token and description saved or deleted, and by
 * {@link #changed} where the database changes tokens by itself (a map's or campaign's deletion, a state deleted). A
 * campaign is forgotten once the change commits; a load that a commit overtook is not kept (see {@link #changeCount}).
 * Within a transaction that writes, nothing is loaded into the cache: it would hold what is not committed.
 */
@Service
public class TokenCache {

    /** What is kept of a campaign: its tokens by map, in order, and its characters' descriptions. */
    private record Campaign(Map<UUID, List<TokenDto>> byMap, Map<UUID, String> descriptions) {
    }

    private final ConcurrentMap<UUID, Campaign> cache = new ConcurrentHashMap<>();
    /** Committed changes per campaign, and those of campaigns since deleted; read and changed under {@link #counting}. */
    private final Map<UUID, Long> changes = new HashMap<>();
    private long forgotten;
    private final Object counting = new Object();
    /** How many times a campaign was read from the database, for tests. */
    private final AtomicLong loads = new AtomicLong();

    private final TokenRepository tokens;
    private final CharacterSheetRepository sheets;
    private final GameSessionRepository sessions;
    private final TransactionTemplate readOnly;
    /** Reads what is committed, whatever transaction the caller is in (see {@link #committedOnMap}). */
    private final TransactionTemplate committed;

    public TokenCache(TokenRepository tokens, CharacterSheetRepository sheets, GameSessionRepository sessions,
                      PlatformTransactionManager transactions) {
        this.tokens = tokens;
        this.sheets = sheets;
        this.sessions = sessions;
        this.readOnly = new TransactionTemplate(transactions);
        this.readOnly.setReadOnly(true);
        this.committed = new TransactionTemplate(transactions);
        this.committed.setReadOnly(true);
        this.committed.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    /** The tokens of a map of the campaign, in the order they were made; none for a map or campaign there is none of. */
    public List<TokenDto> onMap(UUID sessionId, UUID mapId) {
        return campaign(sessionId).byMap().getOrDefault(mapId, List.of());
    }

    /**
     * The tokens of a map as last committed, kept for the next reader even from a transaction that writes: only for one
     * that changes no tokens (the fog's recalculation, which writes the fog alone), as what it changed would not be in
     * them. A miss is read in a transaction of its own, on a connection of its own.
     */
    public List<TokenDto> committedOnMap(UUID sessionId, UUID mapId) {
        Campaign cached = cache.get(sessionId);
        if (cached == null) {
            cached = loadAndKeep(sessionId, committed);
        }
        return cached.byMap().getOrDefault(mapId, List.of());
    }

    /** Every token of the campaign, map by map. */
    public List<TokenDto> all(UUID sessionId) {
        return campaign(sessionId).byMap().values().stream().flatMap(List::stream).toList();
    }

    /** A token of a map, as last saved. */
    public Optional<TokenDto> token(UUID sessionId, UUID mapId, UUID tokenId) {
        return onMap(sessionId, mapId).stream().filter(t -> t.id().equals(tokenId)).findFirst();
    }

    /** The description of a character of the campaign, as last saved ("" for none). */
    public String descriptionOf(UUID sessionId, UUID characterId) {
        return campaign(sessionId).descriptions().getOrDefault(characterId, "");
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

    /**
     * Something of the campaign's tokens or descriptions changed in the transaction under way: it is forgotten once the
     * transaction commits (at once without one). A rolled back change leaves it as it is.
     */
    public void changed(UUID sessionId) {
        if (sessionId == null) {
            return;
        }
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            forget(sessionId);
            return;
        }
        // One synchronization per transaction, with every campaign it changed.
        @SuppressWarnings("unchecked")
        Set<UUID> changed = (Set<UUID>) TransactionSynchronizationManager.getResource(this);
        if (changed == null) {
            Set<UUID> campaigns = new HashSet<>();
            TransactionSynchronizationManager.bindResource(this, campaigns);
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    campaigns.forEach(TokenCache.this::forget);
                }

                /** Before the others: the fog's recalculation, asked for after the commit, must not read what went. */
                @Override
                public int getOrder() {
                    return Ordered.HIGHEST_PRECEDENCE;
                }

                @Override
                public void afterCompletion(int status) {
                    TransactionSynchronizationManager.unbindResourceIfPossible(TokenCache.this);
                }
            });
            changed = campaigns;
        }
        changed.add(sessionId);
    }

    /** A deleted campaign: what is kept of it goes, with its own count (see {@link #changeCount}). */
    public void deleted(UUID sessionId) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            drop(sessionId);
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                drop(sessionId);
            }

            @Override
            public int getOrder() {
                return Ordered.HIGHEST_PRECEDENCE;
            }
        });
    }

    private Campaign campaign(UUID sessionId) {
        Campaign cached = cache.get(sessionId);
        if (cached != null) {
            return cached;
        }
        // A transaction that writes may have changed tokens it has not committed: read in it, and keep nothing.
        if (TransactionSynchronizationManager.isActualTransactionActive()
                && !TransactionSynchronizationManager.isCurrentTransactionReadOnly()) {
            Campaign current = load(sessionId);
            return current == null ? new Campaign(Map.of(), Map.of()) : current;
        }
        return loadAndKeep(sessionId, readOnly);
    }

    /** Reads the campaign in {@code transaction} and keeps it, unless a change committed meanwhile. */
    private Campaign loadAndKeep(UUID sessionId, TransactionTemplate transaction) {
        long before = changeCount(sessionId);
        Campaign loaded = transaction.execute(_ -> load(sessionId));
        if (loaded == null) {
            // Not kept: campaign ids come from clients too, and made-up ones would fill the cache.
            return new Campaign(Map.of(), Map.of());
        }
        cache.put(sessionId, loaded);
        // A change committed while loading may have been read or not: then it is not kept, and the next reader loads
        // again. A change is counted before its entry goes, so either it is seen here or it removes this one.
        if (changeCount(sessionId) != before) {
            cache.remove(sessionId, loaded);
        }
        return loaded;
    }

    /** The campaign's tokens and descriptions from the database; null when there is no such campaign. */
    private Campaign load(UUID sessionId) {
        if (!sessions.existsById(sessionId)) {
            return null;
        }
        loads.incrementAndGet();
        Map<UUID, String> descriptions = new HashMap<>();
        for (CharacterSheet sheet : sheets.findBySessionId(sessionId)) {
            if (!sheet.getDescription().isEmpty()) {
                descriptions.put(sheet.getCharacterId(), sheet.getDescription());
            }
        }
        Map<UUID, List<TokenDto>> byMap = new LinkedHashMap<>();
        tokens.findBySessionId(sessionId).stream()
                .sorted(Comparator.comparing(Token::getCreatedAt).thenComparing(Token::getId))
                .forEach(t -> byMap.computeIfAbsent(t.getMapId(), _ -> new java.util.ArrayList<>())
                        .add(TokenDto.from(t, descriptions.getOrDefault(t.getCharacterId(), ""))));
        Map<UUID, List<TokenDto>> frozen = new LinkedHashMap<>();
        byMap.forEach((map, list) -> frozen.put(map, List.copyOf(list)));
        return new Campaign(java.util.Collections.unmodifiableMap(frozen), Map.copyOf(descriptions));
    }

    /**
     * How many committed changes the campaign has had: its own count, plus every deleted campaign's, so it only ever
     * grows (a deleted campaign's count is dropped, but added to {@link #forgotten}).
     */
    private long changeCount(UUID sessionId) {
        synchronized (counting) {
            return changes.getOrDefault(sessionId, 0L) + forgotten;
        }
    }

    /** Counts a committed change of the campaign, then drops what is kept of it. */
    void forget(UUID sessionId) {
        synchronized (counting) {
            changes.merge(sessionId, 1L, Long::sum);
        }
        cache.remove(sessionId);
    }

    private void drop(UUID sessionId) {
        synchronized (counting) {
            Long counted = changes.remove(sessionId);
            forgotten += (counted == null ? 0 : counted) + 1;
        }
        cache.remove(sessionId);
    }

    /** How many times a campaign was read from the database, for tests. */
    long loads() {
        return loads.get();
    }

    /** How many campaigns are kept, for tests. */
    int kept() {
        return cache.size();
    }
}
