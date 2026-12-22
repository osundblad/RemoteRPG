package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.NoteDto;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.NoteRepository;

import java.util.UUID;

/**
 * Where a dragged token, object or note is as stored, as the event a finished move sends: for a drag that ended without
 * its final move (see {@code se.eris.rrpg.remoterpg.ws.AbandonedDrags}), whose positions under way the others were
 * shown but the server never stored.
 */
@Service
@Transactional(readOnly = true)
public class StoredPositions {

    /** What is dragged. */
    public enum Kind { TOKEN, OBJECT, NOTE }

    private final GameMapRepository maps;
    private final MapObjectRepository objects;
    private final NoteRepository notes;
    /** The campaign's tokens, and their characters' descriptions. */
    private final TokenCache tokenCache;

    public StoredPositions(GameMapRepository maps, MapObjectRepository objects, NoteRepository notes,
                           TokenCache tokenCache) {
        this.tokenCache = tokenCache;
        this.maps = maps;
        this.objects = objects;
        this.notes = notes;
    }

    /**
     * The item's stored position as a settled move on its map, or null when the map is no longer the campaign's or the
     * item is gone from it (deleted meanwhile: its removal was sent already). What the drag showed the players of a
     * token is known where the event is sent ({@code se.eris.rrpg.remoterpg.ws.ShownDrags}).
     */
    public BoardEvent settled(UUID sessionId, UUID mapId, Kind kind, UUID itemId) {
        if (maps.findById(mapId).filter(map -> map.getSessionId().equals(sessionId)).isEmpty()) {
            return null;
        }
        return switch (kind) {
            case TOKEN -> tokenCache.token(sessionId, mapId, itemId)
                    .map(token -> BoardEvent.tokenMoved(mapId, token, true)).orElse(null);
            case OBJECT -> objects.findByIdAndMapId(itemId, mapId)
                    .map(object -> BoardEvent.objectMoved(mapId, MapObjectDto.from(object), true)).orElse(null);
            case NOTE -> notes.findByIdAndMapId(itemId, mapId)
                    .map(note -> BoardEvent.noteMoved(mapId, NoteDto.from(note), true)).orElse(null);
        };
    }
}
