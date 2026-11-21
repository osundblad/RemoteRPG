package se.eris.rrpg.remoterpg.store;

import java.util.List;
import java.util.UUID;
import java.util.function.Function;

/**
 * A kind of thing of a campaign's play state (its maps, tokens, walls, ...): the table of its rows and those of its
 * children, when they are written, and how an entity becomes the rows the store keeps and back (see {@link Kinds}).
 *
 * @param name           a name for messages
 * @param type           the entity
 * @param table          the table of its rows; its first key column is the thing's id
 * @param children       the child tables, whose rows belong to one thing each, written again as a whole
 * @param policy         when its rows reach the database
 * @param campaignColumn the column holding its campaign's id; null for the fog, whose map tells the campaign
 * @param groupColumn    the column it is grouped by in a {@link CampaignRows}: its map's, or its campaign's
 * @param idOf           the id of an entity
 * @param scopeOf        the campaign of an entity; for the fog, its map
 * @param groupOf        the group of an entity (see {@code groupColumn})
 * @param toStored       the rows of an entity
 * @param toEntity       a new entity of the rows
 * @param <E>            the entity
 */
public record Kind<E>(String name, Class<E> type, RowTable<?> table, List<RowTable<?>> children, Policy policy,
                      String campaignColumn, String groupColumn, Function<E, UUID> idOf, Function<E, UUID> scopeOf,
                      Function<E, UUID> groupOf, Function<E, Stored> toStored, Function<Stored, E> toEntity) {

    /** When a kind's changes are written. */
    public enum Policy {
        /** In the transaction that commits them: what changes rarely, and what other rows point at. */
        IMMEDIATE,
        /** Some seconds later, many changes at once (see {@link DelayedWrites}): what changes all the time. */
        DELAYED
    }

    public Kind {
        children = List.copyOf(children);
    }

    /** The thing's id: the first key column of its row. */
    public UUID id(Stored stored) {
        return (UUID) value(stored.row(), table.keys().getFirst());
    }

    /** The id of the group (map or campaign) the thing is kept in. */
    public UUID group(Stored stored) {
        return (UUID) value(stored.row(), groupColumn);
    }

    /** The thing's campaign; null for a kind without a campaign column (the fog). */
    public UUID campaign(Stored stored) {
        return campaignColumn == null ? null : (UUID) value(stored.row(), campaignColumn);
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private Object value(Record row, String column) {
        return ((RowTable) table).value(row, column);
    }

    /** Whether the kind is grouped by map rather than by campaign. */
    public boolean byMap() {
        return "map_id".equals(groupColumn);
    }

    /** Whether {@link #scopeOf} gives a map rather than a campaign (the fog's, which has no campaign column). */
    public boolean scopedByMap() {
        return campaignColumn == null;
    }

    /** Each kind is one constant of {@link Kinds}: the same kind is the same object. */
    @Override
    public boolean equals(Object other) {
        return this == other;
    }

    @Override
    public int hashCode() {
        return System.identityHashCode(this);
    }

    @Override
    public String toString() {
        return name;
    }
}
