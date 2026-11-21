package se.eris.rrpg.remoterpg.service;

import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/** The sheet layouts kept in memory: a stand-in for the database's store, for the unit tests of SheetLayouts. */
public class InMemorySheetLayoutStore implements SheetLayoutStore {

    private final ConcurrentMap<UUID, Layouts> layouts = new ConcurrentHashMap<>();

    @Override
    public Optional<Layouts> find(UUID sessionId) {
        return Optional.ofNullable(layouts.get(sessionId));
    }

    @Override
    public void save(UUID sessionId, Layouts saved) {
        if (saved.none()) {
            layouts.remove(sessionId);
        } else {
            layouts.put(sessionId, saved);
        }
    }

    @Override
    public void remove(UUID sessionId) {
        layouts.remove(sessionId);
    }
}
