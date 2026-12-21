package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;

import java.util.List;
import java.util.Objects;
import java.util.UUID;

/**
 * What a command to add PCs, NPCs or objects added, told only to the connection (the tab) that sent it, under the
 * request id it sent with it: the ids the server made for them and where each landed, so that tab can take them away
 * again to undo adding them.
 */
public record AddedDto(UUID requestId, List<Thing> things) {

    /** One thing added: its id, and where it landed, in board pixels. */
    public record Thing(UUID id, double x, double y) {
    }

    /** The PCs/NPCs and objects that the events say were added, under {@code requestId}. */
    public static @NonNull AddedDto of(UUID requestId, List<BoardEvent> events) {
        return new AddedDto(requestId, things(events));
    }

    /** The PCs/NPCs and objects that the events say were added, in their order; other events are left out. */
    public static @NonNull List<Thing> things(List<BoardEvent> events) {
        return events.stream()
                .map(event -> switch (event.type()) {
                    case TOKEN_ADDED -> new Thing(event.token().id(), event.token().x(), event.token().y());
                    case OBJECT_ADDED -> new Thing(event.object().id(), event.object().x(), event.object().y());
                    default -> null;
                })
                .filter(Objects::nonNull)
                .toList();
    }
}
