package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.dto.SheetLayoutNode;

import java.util.Optional;
import java.util.UUID;

/** Where the campaigns' sheet layouts are kept; a campaign without them uses the default layout. */
public interface SheetLayoutStore {

    /**
     * A campaign's two layouts: the full sheet's (null: the default layout) and the Sheet panel's (null: the panel
     * shows the full sheet's).
     */
    record Layouts(SheetLayoutNode full, SheetLayoutNode panel) {

        public static final Layouts NONE = new Layouts(null, null);

        /** Neither is set: the campaign uses the default layout everywhere. */
        public boolean none() {
            return full == null && panel == null;
        }
    }

    Optional<Layouts> find(UUID sessionId);

    void save(UUID sessionId, Layouts layouts);

    void remove(UUID sessionId);
}
