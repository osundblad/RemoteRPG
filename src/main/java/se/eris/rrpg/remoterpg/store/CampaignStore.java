package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.LongSupplier;

/**
 * The play state of the campaigns in use, kept in memory as the source of truth: each campaign is read from the
 * database once, when first asked for, and then changed here by the {@link UnitOfWork}s that commit; the database gets
 * the changes at the commit or up to half a minute later (see {@link Kind.Policy}). What is kept of a campaign is one
 * {@link CampaignRows}, replaced as a whole at each commit, so a reader on any thread gets a consistent state without
 * waiting.
 *
 * <p>A campaign nobody uses goes from memory once everything of it is written ({@link #forget}), and is read again
 * when next asked for. Only one server may run against a database (see CLAUDE.md): nothing else may write these tables.
 */
@Component
public class CampaignStore {

    /** A campaign in memory, or being read. */
    private static final class Entry {
        private final CompletableFuture<Void> ready = new CompletableFuture<>();
        private volatile CampaignRows rows;
        private volatile long usedAt;
    }

    private final CampaignLoader loader;
    private final JdbcTemplate jdbc;
    private final LongSupplier clock;
    private final ConcurrentMap<UUID, Entry> campaigns = new ConcurrentHashMap<>();
    /**
     * Kind, id: the campaign of each thing of the campaigns in memory. Only for the kinds known by their own ids: the
     * fog is known by its map's (see {@link Kinds#idKind}).
     */
    private final Map<Kind<?>, ConcurrentMap<UUID, UUID>> index = new HashMap<>();
    /** The ids of all campaigns' things, in memory or not: says without the database that an id is nobody's. */
    private final KnownIds ids;
    /** The set of {@link #ids} for the characters (tokens' and sheets' character ids). */
    private static final String CHARACTERS = "character";
    private final Map<Kind<?>, KnownIds.IdSet> idSets = new HashMap<>();
    private final KnownIds.IdSet characterIds = new KnownIds.IdSet(CHARACTERS, "select (select count(*) from token)"
            + " + (select count(*) from character_sheet)", "select character_id from token union all"
            + " select character_id from character_sheet", this::charactersInMemory);
    /** How many times a campaign was read from the database, for tests. */
    private final AtomicLong loads = new AtomicLong();

    @Autowired
    public CampaignStore(CampaignLoader loader, JdbcTemplate jdbc) {
        this(loader, jdbc, System::currentTimeMillis, KnownIds.aThread());
    }

    /** With the ids read by {@code background}. */
    CampaignStore(CampaignLoader loader, JdbcTemplate jdbc, LongSupplier clock, Executor background) {
        this.loader = loader;
        this.jdbc = jdbc;
        this.ids = new KnownIds(jdbc, background, clock);
        this.clock = clock;
        Kinds.ALL.stream().filter(kind -> Kinds.idKind(kind) == kind)
                .forEach(kind -> {
                    ConcurrentMap<UUID, UUID> inMemory = new ConcurrentHashMap<>();
                    index.put(kind, inMemory);
                    String table = kind.table().name();
                    idSets.put(kind, new KnownIds.IdSet(kind.name(), "select count(*) from " + table, "select "
                            + kind.table().keys().getFirst() + " from " + table, inMemory::keySet));
                });
    }

    /** Has the ids of all things read in the background, so that play need not wait for it. */
    @EventListener(ApplicationReadyEvent.class)
    public void readIds() {
        idSets.values().forEach(ids::fill);
        ids.fill(characterIds);
    }

    /** Whether {@link #readIds} is done, for tests. */
    boolean knowsIds() {
        return ids.isFilled(CHARACTERS) && idSets.values().stream().allMatch(set -> ids.isFilled(set.name()));
    }

    /**
     * The campaign as last committed, read from the database the first time (once, however many ask at the same time);
     * null when there is no such campaign, which is not kept (ids come from clients too).
     */
    public CampaignRows committed(UUID campaignId) {
        Entry entry = campaigns.get(campaignId);
        if (entry == null) {
            Entry mine = new Entry();
            entry = campaigns.putIfAbsent(campaignId, mine);
            if (entry == null) {
                entry = mine;
                load(campaignId, mine);
            }
        }
        try {
            entry.ready.join();
        } catch (CompletionException e) {
            throw e.getCause() instanceof RuntimeException runtime ? runtime : e;
        }
        entry.usedAt = clock.getAsLong();
        return entry.rows;
    }

    private void load(UUID campaignId, Entry entry) {
        try {
            CampaignRows rows = loader.load(campaignId);
            if (rows == null) {
                campaigns.remove(campaignId, entry);
            } else {
                loads.incrementAndGet();
                entry.rows = rows;
                indexAll(rows, true);
            }
            entry.ready.complete(null);
        } catch (RuntimeException | Error e) {
            campaigns.remove(campaignId, entry);
            entry.ready.completeExceptionally(e);
            throw e;
        }
    }

    /**
     * The campaign as last committed when it is in memory, without reading it or keeping it there longer; null
     * otherwise, when the database has everything of it.
     */
    @Nullable CampaignRows ifLoaded(UUID campaignId) {
        Entry entry = campaigns.get(campaignId);
        return entry == null || !entry.ready.isDone() ? null : entry.rows;
    }

    /** Whether the campaign is in memory now. */
    public boolean isLoaded(UUID campaignId) {
        Entry entry = campaigns.get(campaignId);
        return entry != null && entry.ready.isDone() && entry.rows != null;
    }

    /** The campaigns in memory now. */
    public @NonNull Collection<UUID> loaded() {
        return List.copyOf(campaigns.keySet());
    }

    /**
     * The campaign a thing belongs to: from memory for the campaigns there, else from the database (where a campaign
     * not in memory has everything written); null when there is no such thing. For the fog, {@code id} is its map's.
     * The database is asked only about an id that may be somebody's ({@link KnownIds}): not about one a client made
     * for a new thing, nor about a thing deleted lately. A campaign is its own, for which nothing is asked.
     */
    public @Nullable UUID campaignOf(Kind<?> kind, @Nullable UUID id) {
        if (id == null) {
            return null;
        }
        Kind<?> owner = Kinds.idKind(kind);
        UUID known = index.get(owner).get(id);
        if (known != null) {
            return known;
        }
        String table = owner.table().name();
        String key = owner.table().keys().getFirst();
        ConcurrentMap<UUID, UUID> inMemory = index.get(owner);
        if (!ids.mayExist(idSets.get(owner), id)) {
            return null;
        }
        if (owner == Kinds.GAME_SESSION) {
            return id; // its own: whether there is such a campaign shows as it is read
        }
        // Once more: a thing made since it was looked for is in memory by now.
        known = inMemory.get(id);
        if (known != null) {
            return known;
        }
        List<UUID> found = jdbc.queryForList("select " + owner.campaignColumn() + " from " + table + " where "
                + key + " = ?", UUID.class, id);
        return found.isEmpty() ? null : found.getFirst();
    }

    /**
     * Whether a campaign in memory has the thing as last committed; for a kind known by an id of its own. What a
     * commit changed is found as soon as it is over.
     */
    boolean hasCommitted(Kind<?> kind, UUID id) {
        UUID campaignId = index.get(Kinds.idKind(kind)).get(id);
        Entry entry = campaignId == null ? null : campaigns.get(campaignId);
        CampaignRows rows = entry == null ? null : entry.rows;
        return rows != null && rows.get(kind, id) != null;
    }

    /**
     * The campaign of a character: of its first token (whose id the character's is), its sheet, or a copy on another
     * map; from memory for the campaigns there, else from the database. Null when there is none.
     */
    public @Nullable UUID campaignOfCharacter(UUID characterId) {
        UUID known = index.get(Kinds.TOKEN).get(characterId);
        if (known == null) {
            known = index.get(Kinds.CHARACTER_SHEET).get(characterId);
        }
        if (known != null) {
            return known;
        }
        for (Entry entry : campaigns.values()) {
            CampaignRows rows = entry.rows;
            if (rows != null && rows.hasCharacter(characterId)) {
                return rows.campaignId();
            }
        }
        if (!ids.mayExist(characterIds, characterId)) {
            return null;
        }
        List<UUID> found = jdbc.queryForList("select session_id from token where character_id = ? union "
                + "select session_id from character_sheet where character_id = ? limit 1", UUID.class, characterId,
                characterId);
        return found.isEmpty() ? null : found.getFirst();
    }

    /**
     * Puts a commit's state in place of the one it was made from. Called by the unit of work that holds the campaign's
     * turn, so nothing else commits to it meanwhile (nor forgets it).
     *
     * <p>A campaign that was not in memory when its unit began ({@code before} is empty: one this commit made, or
     * imported) may have been read by someone else since the database committed: what was read is replaced, as it
     * lacks what is written later. A read still under way is waited for first, so that it does not overwrite the
     * commit's state when it ends.
     */
    void replace(UUID campaignId, CampaignRows before, CampaignRows after, Collection<Change> changes) {
        Entry entry = settled(campaignId);
        if (entry.rows != before && before.version() != 0) {
            throw new IllegalStateException("Campaign " + campaignId + " changed under a commit to it");
        }
        entry.rows = after;
        entry.usedAt = clock.getAsLong();
        for (Change change : changes) {
            Map<UUID, UUID> kindIndex = index.get(change.kind());
            if (kindIndex == null) {
                continue;
            }
            if (change.now() == null) {
                if (kindIndex.remove(change.id(), campaignId)) { // else another campaign has made a thing with it
                    ids.removed(change.kind().name(), change.id(), () -> kindIndex.containsKey(change.id()));
                }
            } else {
                kindIndex.put(change.id(), campaignId);
                ids.added(change.kind().name(), change.id());
                character(change.kind(), change.now()).ifPresent(character -> ids.added(CHARACTERS, character));
            }
        }
    }

    /** The character a token or a sheet is of; none for another kind of thing. */
    private static Optional<UUID> character(Kind<?> kind, Stored thing) {
        return switch (thing.row()) {
            case Rows.TokenRow token when kind == Kinds.TOKEN -> Optional.ofNullable(token.characterId());
            case Rows.CharacterSheetRow sheet when kind == Kinds.CHARACTER_SHEET -> Optional.of(sheet.characterId());
            default -> Optional.empty();
        };
    }

    /** The characters of the campaigns in memory. */
    private List<UUID> charactersInMemory() {
        List<UUID> characters = new ArrayList<>(index.get(Kinds.CHARACTER_SHEET).keySet());
        for (Entry entry : campaigns.values()) {
            CampaignRows rows = entry.rows;
            if (rows != null) {
                rows.all(Kinds.TOKEN).forEach(token -> character(Kinds.TOKEN, token).ifPresent(characters::add));
            }
        }
        return characters;
    }

    /**
     * The campaign's entry, once a read of it under way has ended; a new one, ready and empty, when it is not in
     * memory.
     */
    private Entry settled(UUID campaignId) {
        while (true) {
            Entry entry = campaigns.get(campaignId);
            if (entry == null) {
                Entry mine = new Entry();
                mine.ready.complete(null);
                entry = campaigns.putIfAbsent(campaignId, mine);
                if (entry == null) {
                    return mine;
                }
            }
            try {
                entry.ready.join();
            } catch (CompletionException e) {
                // The read failed, and its entry went: look again.
            }
            if (campaigns.get(campaignId) == entry) {
                return entry;
            }
        }
    }

    /** A deleted campaign: it goes from memory. */
    void deleted(UUID campaignId) {
        Entry entry = campaigns.remove(campaignId);
        if (entry != null && entry.rows != null) {
            indexAll(entry.rows, false);
        }
    }

    /**
     * Forgets a campaign that nobody used for {@code idleMillis}, so it is read again when next asked for. The caller
     * holds its turn, and makes sure nothing of it waits to be written.
     */
    boolean forget(UUID campaignId, long idleMillis) {
        Entry entry = campaigns.get(campaignId);
        if (entry == null || !entry.ready.isDone() || clock.getAsLong() - entry.usedAt < idleMillis) {
            return false;
        }
        if (campaigns.remove(campaignId, entry) && entry.rows != null) {
            indexAll(entry.rows, false);
        }
        return true;
    }

    private void indexAll(CampaignRows rows, boolean add) {
        for (Map.Entry<Kind<?>, ConcurrentMap<UUID, UUID>> kindEntry : index.entrySet()) {
            Map<UUID, UUID> kindIndex = kindEntry.getValue();
            List<UUID> ids = new ArrayList<>(rows.ids(kindEntry.getKey()));
            for (UUID id : ids) {
                if (add) {
                    kindIndex.put(id, rows.campaignId());
                } else {
                    kindIndex.remove(id, rows.campaignId());
                }
            }
        }
    }

    /** Whether the campaigns of the things of a kind are kept here, for tests. */
    boolean indexes(Kind<?> kind) {
        return index.containsKey(kind);
    }

    /** How many times a campaign was read from the database, for tests. */
    public long loads() {
        return loads.get();
    }
}
