package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.dto.SheetLayoutNode;

import java.util.Optional;
import java.util.UUID;

/** Where the campaigns' sheet layouts are kept; a campaign without one uses the default layout. */
public interface SheetLayoutStore {

    Optional<SheetLayoutNode> find(UUID sessionId);

    void save(UUID sessionId, SheetLayoutNode layout);

    void remove(UUID sessionId);
}
