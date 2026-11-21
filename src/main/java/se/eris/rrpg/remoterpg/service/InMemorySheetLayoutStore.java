package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Component;

import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * Keeps the sheet layouts in memory only, a stand-in while the feature is tried out: nothing is written to the
 * database, so no migration is needed yet. Every layout is lost when the server restarts, and campaigns then show the
 * default layout until the GM saves or uploads theirs again (the rules file carries it). To be replaced by a store in
 * the database.
 */
@Component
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
