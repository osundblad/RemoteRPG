package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.Nullable;

import java.util.List;
import java.util.Objects;
import java.util.Set;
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
 * @param atOnceColumns  for a kind of the policy {@link Policy#STRUCTURE}, the columns of its row whose changes are
 *                       written in the transaction that commits them; none for the other policies
 * @param <E>            the entity
 */
public record Kind<E>(String name, Class<E> type, RowTable<?> table, List<RowTable<?>> children, Policy policy,
                      String campaignColumn, String groupColumn, Function<E, UUID> idOf, Function<E, UUID> scopeOf,
                      Function<E, UUID> groupOf, Function<E, Stored> toStored, Function<Stored, E> toEntity,
                      Set<String> atOnceColumns) {

    /** When a kind's changes are written. */
    public enum Policy {
        /** In the transaction that commits them: what changes rarely, in the campaign's settings and its members. */
        IMMEDIATE,
        /** Some seconds later, many changes at once (see {@link DelayedWrites}): what changes all the time. */
        DELAYED,
        /**
         * What other rows point at and play changes all the time (a campaign with its game time, a map with its turn
         * and its fight). In the transaction that commits it: a new one, a deleted one, and a change to one of its
         * {@link Kind#atOnceColumns()} (what the database checks, as an invitation code no other campaign has, and
         * what rows are found by in the database, as a campaign's owner). Its other changes some seconds later, as
         * {@link #DELAYED}.
         */
        STRUCTURE
    }

    /** A kind none of whose columns is written at once by itself: of the policy the whole kind has. */
    public Kind(String name, Class<E> type, RowTable<?> table, List<RowTable<?>> children, Policy policy,
                String campaignColumn, String groupColumn, Function<E, UUID> idOf, Function<E, UUID> scopeOf,
                Function<E, UUID> groupOf, Function<E, Stored> toStored, Function<Stored, E> toEntity) {
        this(name, type, table, children, policy, campaignColumn, groupColumn, idOf, scopeOf, groupOf, toStored,
                toEntity, Set.of());
    }

    public Kind {
        children = List.copyOf(children);
        atOnceColumns = Set.copyOf(atOnceColumns);
        if (policy != Policy.STRUCTURE && !atOnceColumns.isEmpty()) {
            throw new IllegalArgumentException("Only a kind of the policy STRUCTURE names columns written at once");
        }
        if (!table.columns().containsAll(atOnceColumns)) {
            throw new IllegalArgumentException("The table " + table.name() + " has not all of " + atOnceColumns);
        }
    }

    /**
     * Whether the change of a thing from {@code before} to {@code now} (either null: made, or gone) is written in the
     * transaction that commits it, rather than some seconds later.
     */
    public boolean atOnce(@Nullable Stored before, @Nullable Stored now) {
        return switch (policy) {
            case IMMEDIATE -> true;
            case DELAYED -> false;
            case STRUCTURE -> before == null || now == null || atOnceColumns.stream()
                    .anyMatch(column -> !Objects.equals(value(before.row(), column), value(now.row(), column)));
        };
    }

    /** The thing's id: the first key column of its row. */
    public UUID id(Stored stored) {
        return (UUID) value(stored.row(), table.keys().getFirst());
    }

    /** The id of the group (map or campaign) the thing is kept in. */
    public UUID group(Stored stored) {
        return (UUID) value(stored.row(), groupColumn);
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private Object value(Record row, String column) {
        return ((RowTable) table).value(row, column);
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
