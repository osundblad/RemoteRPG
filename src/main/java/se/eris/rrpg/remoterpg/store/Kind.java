package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.Nullable;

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
 * @param settled        for a kind of the policy {@link Policy#STRUCTURE}, a row without what play changes all the
 *                       time: a change of anything in it is written in the transaction that commits it; null for the
 *                       other policies
 * @param soon           for a kind of the policy {@link Policy#STRUCTURE}, what of a row that may wait is written as
 *                       soon as it can be, rather than with the next save; null for the other policies
 * @param <E>            the entity
 */
public record Kind<E>(String name, Class<E> type, RowTable<?> table, List<RowTable<?>> children, Policy policy,
                      String campaignColumn, String groupColumn, Function<E, UUID> idOf, Function<E, UUID> scopeOf,
                      Function<E, UUID> groupOf, Function<E, Stored> toStored, Function<Stored, E> toEntity,
                      @Nullable Function<Record, Object> settled, @Nullable Function<Record, Object> soon) {

    /** When a kind's changes are written. */
    public enum Policy {
        /** In the transaction that commits them: what changes rarely, in the campaign's settings and its members. */
        IMMEDIATE,
        /**
         * Up to half a minute later, many changes at once (see {@link DelayedWrites}): what changes all the time. Who
         * controls a token, and whether the players see a note, a wall, an object or a clock, too.
         */
        DELAYED,
        /**
         * What other rows point at and play changes a part of all the time (a campaign with its game time, a map with
         * its turn and its fight). Only that part is written later, as {@link #DELAYED}: a new one, a
         * deleted one and any other change (see {@link Kind#settled()}: who may do what, what the database checks or
         * finds rows by) in the transaction that commits it. In between is what the GM must be able to do while the
         * database is away, and a crash should not undo (see {@link Kind#soon()}: a map shown or hidden, the players
         * paused): it does not wait for the database, but is written right after.
         */
        STRUCTURE
    }

    /** A kind whose changes are all written as its policy says. */
    public Kind(String name, Class<E> type, RowTable<?> table, List<RowTable<?>> children, Policy policy,
                String campaignColumn, String groupColumn, Function<E, UUID> idOf, Function<E, UUID> scopeOf,
                Function<E, UUID> groupOf, Function<E, Stored> toStored, Function<Stored, E> toEntity) {
        this(name, type, table, children, policy, campaignColumn, groupColumn, idOf, scopeOf, groupOf, toStored,
                toEntity, null, null);
    }

    public Kind {
        children = List.copyOf(children);
        if ((policy == Policy.STRUCTURE) != (settled != null) || (settled != null) != (soon != null)) {
            throw new IllegalArgumentException("A kind of the policy STRUCTURE, and no other, tells what of it may wait");
        }
    }

    /**
     * Whether the change of a thing from {@code before} to {@code now} (either null: made, or gone) is written in the
     * transaction that commits it, rather than later.
     */
    public boolean atOnce(@Nullable Stored before, @Nullable Stored now) {
        return switch (policy) {
            case IMMEDIATE -> true;
            case DELAYED -> false;
            case STRUCTURE -> before == null || now == null || !sameButForPlay(before, now);
        };
    }

    /**
     * Whether the change of a thing from {@code before} to {@code now} (either null: made, or gone), when it is not
     * written {@link #atOnce}, is written as soon as it can be, rather than with the next save.
     */
    public boolean soon(@Nullable Stored before, @Nullable Stored now) {
        return soon != null && before != null && now != null
                && !soon.apply(before.row()).equals(soon.apply(now.row()));
    }

    /** Whether two states of a thing of a kind of the policy {@link Policy#STRUCTURE} differ only in what may wait. */
    boolean sameButForPlay(Stored one, Stored other) {
        return settled != null && settled.apply(one.row()).equals(settled.apply(other.row()));
    }

    /** The thing's id: the first key column of its row. */
    public UUID id(Stored stored) {
        return (UUID) value(stored.row(), table.keys().getFirst());
    }

    /** The id of the campaign the thing is of; null when its row does not say (the fog's, which names its map only). */
    public @Nullable UUID campaign(Stored stored) {
        return campaignColumn == null ? null : (UUID) value(stored.row(), campaignColumn);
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
