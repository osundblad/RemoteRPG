package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.stream.Stream;

/**
 * A campaign's play state at one commit: every thing of every kind, as {@link Stored} rows, in groups (a map's tokens,
 * the campaign's states). Never changed: a commit makes a new one ({@link #with}), copying only the groups it changes,
 * so readers on any thread share it without locking. What is worked out from it (the board's records, see
 * {@link #view}) is kept with it; what is worked out from one group of it alone ({@link #groupView}) goes on to the
 * states after it too, until that group changes.
 */
public final class CampaignRows {

    private final UUID campaignId;
    /** Counts the commits of the campaign since it was loaded: a newer state has a higher one. */
    private final long version;
    /** Kind, group, id: the things. Groups without things are left out. */
    private final Map<Kind<?>, Map<UUID, Map<UUID, Stored>>> things;
    /** Kind, id: the group of each thing. */
    private final Map<Kind<?>, Map<UUID, UUID>> groups;
    private final ConcurrentMap<Object, Object> views = new ConcurrentHashMap<>();

    /** What a view of one group alone is kept under (see {@link #groupView}). */
    private record GroupView(Kind<?> kind, UUID group, Object key) {
    }

    private CampaignRows(UUID campaignId, long version, Map<Kind<?>, Map<UUID, Map<UUID, Stored>>> things,
                         Map<Kind<?>, Map<UUID, UUID>> groups) {
        this.campaignId = campaignId;
        this.version = version;
        this.things = things;
        this.groups = groups;
    }

    /** A campaign with nothing in it yet: one being made. */
    public static @NonNull CampaignRows empty(UUID campaignId) {
        return new CampaignRows(campaignId, 0, Map.of(), Map.of());
    }

    /** A campaign as loaded: {@code loaded} has every thing of each kind. */
    static CampaignRows of(UUID campaignId, Map<Kind<?>, List<Stored>> loaded) {
        Map<Kind<?>, Map<UUID, Stored>> changes = new HashMap<>();
        loaded.forEach((kind, list) -> {
            Map<UUID, Stored> byId = new HashMap<>();
            list.forEach(stored -> byId.put(kind.id(stored), stored));
            changes.put(kind, byId);
        });
        return empty(campaignId).with(changes);
    }

    public UUID campaignId() {
        return campaignId;
    }

    public long version() {
        return version;
    }

    /** The thing of a kind with an id; null when there is none. */
    public @Nullable Stored get(Kind<?> kind, UUID id) {
        UUID group = groups.getOrDefault(kind, Map.of()).get(id);
        return group == null ? null : things.get(kind).get(group).get(id);
    }

    /** The things of a kind in a group (on a map, or in the campaign), in no order. */
    public Collection<Stored> group(Kind<?> kind, UUID group) {
        return things.getOrDefault(kind, Map.of()).getOrDefault(group, Map.of()).values();
    }

    /** Every thing of a kind, in no order. */
    public Stream<Stored> all(Kind<?> kind) {
        return things.getOrDefault(kind, Map.of()).values().stream().flatMap(m -> m.values().stream());
    }

    /** The ids of every thing of a kind. */
    public Collection<UUID> ids(Kind<?> kind) {
        return groups.getOrDefault(kind, Map.of()).keySet();
    }

    /** Whether a token of the campaign is the character's: its first one (whose id the character's is) or a copy. */
    public boolean hasCharacter(UUID characterId) {
        return all(Kinds.TOKEN).anyMatch(t -> characterId.equals(((Rows.TokenRow) t.row()).characterId()));
    }

    /** How many things of a kind there are. */
    public int count(Kind<?> kind) {
        return groups.getOrDefault(kind, Map.of()).size();
    }

    /**
     * What is worked out from this state under a key (a map's token records), made once and kept with it. {@code make}
     * must give the same for the same key, and must not change.
     */
    @SuppressWarnings("unchecked")
    public <T> T view(Object key, Supplier<T> make) {
        Object made = views.get(key);
        if (made == null) {
            made = make.get();
            Object raced = views.putIfAbsent(key, made);
            if (raced != null) {
                made = raced;
            }
        }
        return (T) made;
    }

    /**
     * What is worked out from the things of one group alone (a map's walls as records), made once and kept with this
     * state, and with each state after it for as long as the group is as it is here: a commit that moves a token
     * leaves a map's walls and drawings as they were worked out. What is made of a group with nothing in it goes on
     * only while the group is a map of the campaign. {@code make} is given the group's things, in no
     * order, and nothing else of the state, since a change to anything else leaves what it made standing; it must give
     * the same for the same things, and what it gives must not change.
     */
    @SuppressWarnings("unchecked")
    public <T> T groupView(Kind<?> kind, UUID group, Object key, Function<Collection<Stored>, T> make) {
        return view(new GroupView(kind, group, key), () -> make.apply(group(kind, group)));
    }

    /**
     * The group's things as this state holds them, null for none: the same object in the state after a commit that
     * changed nothing in the group ({@link #with} copies only the groups it changes).
     */
    private @Nullable Map<UUID, Stored> held(Kind<?> kind, UUID group) {
        return things.getOrDefault(kind, Map.of()).get(group);
    }

    /**
     * Gives {@code next}, a state made from this one, the views of the groups that are in it as they are here. A group
     * with nothing in it is as it was in every state after, also once the map it was a group of is gone, and its views
     * would then be kept for as long as the campaign is: so such a group's views go on only while {@code next} has
     * the map. Whether another thing has the group's id says nothing: a client chooses the id of a new drawing.
     */
    private void carryGroupViews(CampaignRows next) {
        views.forEach((key, made) -> {
            if (key instanceof GroupView(Kind<?> kind, UUID group, Object _)) {
                Map<UUID, Stored> here = held(kind, group);
                if (here == next.held(kind, group) && (here != null || next.hasMap(group))) {
                    next.views.put(key, made);
                }
            }
        });
    }

    /** Whether a map has the id. */
    private boolean hasMap(UUID id) {
        return groups.getOrDefault(Kinds.GAME_MAP, Map.of()).containsKey(id);
    }

    /** How many things worked out from this state are kept with it. */
    int views() {
        return views.size();
    }

    /** Whether a thing of any kind has the id. */
    private boolean has(UUID id) {
        return groups.values().stream().anyMatch(byId -> byId.containsKey(id));
    }

    /**
     * This state with changes: by kind, the new rows of each thing by id, or null for a thing that goes. A thing that
     * moves to another group (a token to another map) goes from its old one.
     */
    public @NonNull CampaignRows with(Map<Kind<?>, Map<UUID, Stored>> changes) {
        if (changes.values().stream().allMatch(Map::isEmpty)) {
            return this;
        }
        Map<Kind<?>, Map<UUID, Map<UUID, Stored>>> newThings = new HashMap<>(things);
        Map<Kind<?>, Map<UUID, UUID>> newGroups = new HashMap<>(groups);
        changes.forEach((kind, byId) -> {
            if (byId.isEmpty()) {
                return;
            }
            Map<UUID, Map<UUID, Stored>> kindThings = new HashMap<>(things.getOrDefault(kind, Map.of()));
            Map<UUID, UUID> oldGroups = groups.getOrDefault(kind, Map.of());
            Map<UUID, UUID> kindGroups = null;
            Map<UUID, Map<UUID, Stored>> copied = new HashMap<>();
            for (Map.Entry<UUID, Stored> change : byId.entrySet()) {
                UUID id = change.getKey();
                Stored now = change.getValue();
                UUID oldGroup = oldGroups.get(id);
                UUID newGroup = now == null ? null : kind.group(now);
                if (oldGroup != null && !oldGroup.equals(newGroup)) {
                    writable(kindThings, copied, oldGroup).remove(id);
                }
                if (now != null) {
                    writable(kindThings, copied, newGroup).put(id, now);
                }
                if (!Objects.equals(oldGroup, newGroup)) {
                    if (kindGroups == null) {
                        kindGroups = new HashMap<>(oldGroups);
                    }
                    if (newGroup == null) {
                        kindGroups.remove(id);
                    } else {
                        kindGroups.put(id, newGroup);
                    }
                }
            }
            copied.forEach((group, groupThings) -> {
                if (groupThings.isEmpty()) {
                    kindThings.remove(group);
                } else {
                    kindThings.put(group, Collections.unmodifiableMap(groupThings));
                }
            });
            newThings.put(kind, Collections.unmodifiableMap(kindThings));
            if (kindGroups != null) {
                newGroups.put(kind, Collections.unmodifiableMap(kindGroups));
            }
        });
        CampaignRows next = new CampaignRows(campaignId, version + 1, Collections.unmodifiableMap(newThings),
                Collections.unmodifiableMap(newGroups));
        carryGroupViews(next);
        return next;
    }

    /** The group's things to change, copied once per {@link #with}. */
    private static Map<UUID, Stored> writable(Map<UUID, Map<UUID, Stored>> kindThings,
                                              Map<UUID, Map<UUID, Stored>> copied, UUID group) {
        return copied.computeIfAbsent(group, g -> new HashMap<>(kindThings.getOrDefault(g, Map.of())));
    }

    @Override
    public @NonNull String toString() {
        return "CampaignRows[" + campaignId + " v" + version + "]";
    }
}
