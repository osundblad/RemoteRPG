package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.Nullable;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * What the database's foreign keys do when a row goes, done to the campaign in memory as well, in the same commit: a
 * map's tokens go with it, a token's owner who leaves the campaign is cleared, a state that is deleted leaves the
 * tokens in it. Without this, what is kept would hold what the database dropped, and write it back later. The rules
 * are those of the migrations ({@code StoreSchemaTests} compares them); a campaign that goes takes everything with it,
 * and a thing's child rows go with the thing, so neither is a rule here.
 */
final class Cascades {

    private Cascades() {
    }

    enum Action {
        CASCADE, SET_NULL
    }

    /** A foreign key: {@code table.column} points at {@code parentTable}'s key, doing {@code action} when it goes. */
    record Rule(String table, String column, String parentTable, Action action) {
    }

    /** In the order they are applied: a rule's deletions can set off a later rule (a table's locations, their HP). */
    static final List<Rule> RULES = List.of(
            new Rule("token", "map_id", "game_map", Action.CASCADE),
            new Rule("wall", "map_id", "game_map", Action.CASCADE),
            new Rule("map_object", "map_id", "game_map", Action.CASCADE),
            new Rule("map_floor", "map_id", "game_map", Action.CASCADE),
            new Rule("stroke", "map_id", "game_map", Action.CASCADE),
            new Rule("note", "map_id", "game_map", Action.CASCADE),
            new Rule("fog_state", "map_id", "game_map", Action.CASCADE),
            new Rule("travel_map", "map_id", "game_map", Action.CASCADE),
            new Rule("travel_site", "map_id", "game_map", Action.CASCADE),
            new Rule("travel_site", "local_map_id", "game_map", Action.SET_NULL),
            new Rule("token", "owner_participant_id", "participant", Action.SET_NULL),
            new Rule("handout_player", "participant_id", "participant", Action.CASCADE),
            new Rule("token_state", "state_id", "campaign_state", Action.CASCADE),
            new Rule("character_stat", "stat_id", "campaign_stat", Action.CASCADE),
            new Rule("character_sheet", "hit_location_table_id", "hit_location_table", Action.SET_NULL),
            new Rule("hit_location", "table_id", "hit_location_table", Action.CASCADE),
            new Rule("character_location_hp", "location_id", "hit_location", Action.CASCADE));

    /**
     * The changes with what their deletions cascade to added (by kind, id: the new rows, or null for gone). Changes
     * already made to a thing are built on, not undone.
     */
    static Map<Kind<?>, Map<UUID, Stored>> apply(CampaignRows base, Map<Kind<?>, Map<UUID, Stored>> changes) {
        Map<Kind<?>, Map<UUID, Stored>> all = new HashMap<>();
        changes.forEach((kind, byId) -> all.put(kind, new HashMap<>(byId)));
        for (Rule rule : RULES) {
            Kind<?> parent = rootKind(rule.parentTable());
            Set<UUID> gone = new HashSet<>();
            all.getOrDefault(parent, Map.of()).forEach((id, now) -> {
                if (now == null) {
                    gone.add(id);
                }
            });
            if (gone.isEmpty()) {
                continue;
            }
            CampaignRows draft = base.with(all);
            Kind<?> root = rootKindOrNull(rule.table());
            if (root != null) {
                cascadeRoot(rule, root, gone, draft, all);
            } else {
                cascadeChild(rule, gone, draft, all);
            }
        }
        return all;
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private static void cascadeRoot(Rule rule, Kind<?> kind, Set<UUID> gone, CampaignRows draft,
                                    Map<Kind<?>, Map<UUID, Stored>> all) {
        RowTable table = kind.table();
        draft.all(kind).forEach(stored -> {
            Object value = table.value(stored.row(), rule.column());
            if (value != null && gone.contains(value)) {
                Stored now = rule.action() == Action.CASCADE ? null
                        : new Stored(table.with(stored.row(), rule.column(), null), stored.children());
                all.computeIfAbsent(kind, _ -> new HashMap<>()).put(kind.id(stored), now);
            }
        });
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private static void cascadeChild(Rule rule, Set<UUID> gone, CampaignRows draft,
                                     Map<Kind<?>, Map<UUID, Stored>> all) {
        for (Kind<?> kind : Kinds.ALL) {
            for (int i = 0; i < kind.children().size(); i++) {
                RowTable child = kind.children().get(i);
                if (!child.name().equals(rule.table())) {
                    continue;
                }
                int index = i;
                draft.all(kind).forEach(stored -> {
                    List<Record> rows = stored.children(index);
                    List<Record> kept = rows.stream()
                            .filter(row -> !gone.contains(child.value(row, rule.column()))).toList();
                    if (kept.size() != rows.size()) {
                        List<List<? extends Record>> children = new ArrayList<>(stored.children());
                        children.set(index, kept);
                        all.computeIfAbsent(kind, _ -> new HashMap<>())
                                .put(kind.id(stored), new Stored(stored.row(), children));
                    }
                });
            }
        }
    }

    private static Kind<?> rootKind(String table) {
        Kind<?> kind = rootKindOrNull(table);
        if (kind == null) {
            throw new IllegalArgumentException("No kind has the table " + table);
        }
        return kind;
    }

    private static @Nullable Kind<?> rootKindOrNull(String table) {
        return Kinds.ALL.stream().filter(k -> k.table().name().equals(table)).findFirst().orElse(null);
    }
}
