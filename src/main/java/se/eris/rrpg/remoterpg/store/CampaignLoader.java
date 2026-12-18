package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Reads a campaign's play state from the database: every row of every kind, with one select per table (see
 * {@link Kinds}). Child rows that keep an order have a column for it (a token's states, wounds and weapons), and come
 * in that order, the order in which {@link Kinds} writes them, so that a thing read and not changed is the same as
 * stored and is not written again; the others (a sheet's stats and hit points, one per stat or location) come in the
 * order they happen to be stored, which means nothing.
 */
@Component
public class CampaignLoader {

    private final JdbcTemplate jdbc;

    public CampaignLoader(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** The campaign as stored; null when there is no such campaign. */
    public @Nullable CampaignRows load(UUID campaignId) {
        Map<Kind<?>, List<Stored>> loaded = new LinkedHashMap<>();
        for (Kind<?> kind : Kinds.ALL) {
            List<? extends Record> rows = rows(kind.table(), "t", filter(kind, "t"), campaignId);
            if (kind == Kinds.GAME_SESSION && rows.isEmpty()) {
                return null;
            }
            List<Map<UUID, List<Record>>> children = new ArrayList<>();
            for (RowTable<?> child : kind.children()) {
                String join = " join " + kind.table().name() + " t on t." + kind.table().keys().getFirst() + " = c."
                        + child.parentColumn() + " where " + filter(kind, "t") + " order by " + order(child, "c");
                Map<UUID, List<Record>> byParent = new HashMap<>();
                for (Record row : rows(child, "c", null, campaignId, join)) {
                    byParent.computeIfAbsent(parentOf(child, row), _ -> new ArrayList<>()).add(row);
                }
                children.add(byParent);
            }
            List<Stored> things = new ArrayList<>();
            for (Record row : rows) {
                Stored bare = Stored.of(row);
                UUID id = kind.id(bare);
                things.add(new Stored(row, children.stream()
                        .<List<? extends Record>>map(byParent -> byParent.getOrDefault(id, List.of())).toList()));
            }
            loaded.put(kind, things);
        }
        return CampaignRows.of(campaignId, loaded);
    }

    /** The condition on a kind's table (as {@code alias}) that picks the campaign's rows. */
    private static @NonNull String filter(Kind<?> kind, String alias) {
        if (kind.campaignColumn() != null) {
            return alias + "." + kind.campaignColumn() + " = ?";
        }
        // The fog: its map's campaign.
        return alias + ".map_id in (select id from game_map where session_id = ?)";
    }

    /** The order of a child table's rows: by their sort order when they keep one, else as they are stored. */
    private static String order(RowTable<?> child, String alias) {
        return alias + (child.columns().contains("sort_order") ? ".sort_order" : ".ctid");
    }

    private <R extends Record> List<R> rows(RowTable<R> table, String alias, String where, UUID campaignId) {
        return rows(table, alias, where, campaignId, null);
    }

    private <R extends Record> List<R> rows(RowTable<R> table, String alias, String where, UUID campaignId,
                                            @Nullable String join) {
        String sql = "select " + table.selectList(alias) + " from " + table.name() + " " + alias
                + (join != null ? join : " where " + where);
        return jdbc.query(sql, (rs, _) -> table.read(rs), campaignId);
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private static UUID parentOf(RowTable<?> child, Record row) {
        return (UUID) ((RowTable) child).value(row, child.parentColumn());
    }
}
