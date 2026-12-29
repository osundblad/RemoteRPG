package se.eris.rrpg.remoterpg.service;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.ToLongFunction;

/**
 * How large the tables of each project count as ({@link
 * se.eris.rrpg.remoterpg.repository.GeneratorTableRepository#sizeOnceRead}), kept until the project changes ({@link
 * TableProjectChanges}): asked before the tables are rolled on, which play does without asking the database.
 */
final class TableSizes {

    /** The most projects whose size is kept: far more than are kept read ({@link ParsedTables}), a size being small. */
    static final int KEPT = 10_000;

    private final ToLongFunction<UUID> stored;
    private final TableProjectChanges changes;

    /** The size of a project when it had been changed {@code changes} times. */
    private record Size(long changes, long size) {
    }

    private final Map<UUID, Size> sizes = new LinkedHashMap<>(16, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<UUID, Size> eldest) {
            return size() > KEPT;
        }
    };

    /** With {@code stored} giving the size of a project's tables, asked without the lock of this. */
    TableSizes(ToLongFunction<UUID> stored, TableProjectChanges changes) {
        this.stored = stored;
        this.changes = changes;
    }

    /** How large the projects' tables count as together; a project that is gone has none. */
    long of(List<UUID> projectIds) {
        return projectIds.stream().mapToLong(this::of).sum();
    }

    /** How large the project's tables count as. */
    long of(UUID projectId) {
        long count = changes.of(projectId); // before the size is asked for: a change meanwhile makes it not current
        Size size;
        synchronized (sizes) {
            size = sizes.get(projectId);
        }
        if (size == null || size.changes() != count) {
            return asked(projectId, count);
        }
        return size.size();
    }

    /** Asks for the size, once for all who want it meanwhile: the database reads all of the tables' text for it. */
    private long asked(UUID projectId, long count) {
        Asking key = new Asking(projectId, count);
        CompletableFuture<Long> mine = new CompletableFuture<>();
        CompletableFuture<Long> others = underWay.putIfAbsent(key, mine);
        if (others != null) {
            try {
                return others.join();
            } catch (CompletionException e) {
                throw e.getCause() instanceof RuntimeException cause ? cause : e;
            }
        }
        try {
            long size = stored.applyAsLong(projectId);
            synchronized (sizes) {
                sizes.put(projectId, new Size(count, size));
            }
            mine.complete(size);
            return size;
        } catch (RuntimeException | Error e) {
            mine.completeExceptionally(e);
            throw e;
        } finally {
            underWay.remove(key);
        }
    }

    /** A project's size being asked for, as it was when it had been changed {@code changes} times. */
    private record Asking(UUID projectId, long changes) {
    }

    private final Map<Asking, CompletableFuture<Long>> underWay = new ConcurrentHashMap<>();
}
