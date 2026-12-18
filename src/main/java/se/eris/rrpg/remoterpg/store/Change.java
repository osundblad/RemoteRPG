package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.UUID;

/**
 * A thing of a campaign that changed: what it is now, or null when it went; and whether its child rows changed too
 * (a token's states, rather than only where it stands), so that they are written again.
 */
public record Change(Kind<?> kind, UUID id, Stored now, boolean childrenChanged) {

    /** The change from {@code before} to {@code now} (either null: made, or gone). */
    static @NonNull Change of(Kind<?> kind, UUID id, @Nullable Stored before, @Nullable Stored now) {
        boolean children = now != null && (before == null ? now.children().stream().anyMatch(c -> !c.isEmpty())
                : !before.children().equals(now.children()));
        return new Change(kind, id, now, children);
    }

    /**
     * Both changes as one: the later's rows, with the child rows written if either changed them, or if the thing was
     * deleted and made again (the deletion would have taken the old child rows with it).
     */
    @NonNull Change then(Change later) {
        boolean madeAgain = now == null && later.now != null;
        return new Change(kind, id, later.now, childrenChanged || later.childrenChanged || madeAgain);
    }
}
