package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * A campaign's list that the GM saves whole, in its new order (stats, skills, states, gear): each entry with an id is
 * the stored one of that id, changed; one without is new; the stored ones left out go. Or only put in a new order
 * (maps, objects, floors), the list naming each stored one once.
 */
final class OrderedLists {

    private OrderedLists() {
    }

    /** Makes a new entry, at {@code index} in the list. */
    @FunctionalInterface
    interface Create<D, E> {
        E create(D entry, int index);
    }

    /** Changes a stored entry to what the list says, at {@code index} in it. */
    @FunctionalInterface
    interface Change<D, E> {
        void change(D entry, E stored, int index);
    }

    /** The entries to save, in the list's order, and the ids of the stored ones to delete. */
    record Merged<E>(List<E> saved, Set<UUID> removed) {
    }

    /**
     * The list merged into the stored entries; an id the campaign has no entry of, or that the list has twice, is
     * refused with {@code unknown} (e.g. "Unknown stat").
     */
    static <D, E> @NonNull Merged<E> merge(List<D> list, List<E> stored, Function<D, UUID> idIn, Function<E, UUID> idOf,
                                           Create<D, E> create, Change<D, E> change, String unknown) {
        Map<UUID, E> existing = stored.stream().collect(Collectors.toMap(idOf, Function.identity()));
        Set<UUID> kept = new HashSet<>();
        List<E> saved = new ArrayList<>();
        for (int i = 0; i < list.size(); i++) {
            D entry = list.get(i);
            UUID id = idIn.apply(entry);
            E item;
            if (id == null) {
                item = create.create(entry, i);
            } else {
                item = existing.get(id);
                if (item == null || !kept.add(id)) {
                    throw Errors.badRequest(unknown);
                }
                change.change(entry, item, i);
            }
            saved.add(item);
        }
        Set<UUID> removed = new HashSet<>(existing.keySet());
        removed.removeAll(kept);
        return new Merged<>(saved, removed);
    }

    /**
     * The stored entries in the order {@code ids} lists them, which names each of them once (null as none); a list that
     * names others, or leaves one out (made or deleted meanwhile), is refused with {@code outOfDate} (e.g. "The map
     * list is out of date").
     */
    static <E> @NonNull List<E> inListedOrder(@Nullable List<UUID> ids, List<E> stored, Function<E, UUID> idOf,
                                              String outOfDate) {
        List<UUID> listed = ids == null ? List.of() : ids;
        Map<UUID, E> byId = stored.stream().collect(Collectors.toMap(idOf, Function.identity()));
        if (listed.size() != byId.size() || !byId.keySet().equals(new HashSet<>(listed))) {
            throw Errors.badRequest(outOfDate);
        }
        return listed.stream().map(byId::get).toList();
    }
}
