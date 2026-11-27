package se.eris.rrpg.remoterpg.web;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;

import java.security.Principal;
import java.util.UUID;

/**
 * The board as the caller sees it (see BoardSnapshots), and for the GM a map as the players would see it from a spot.
 */
@RestController
@RequestMapping("/api")
public class BoardController {

    private final BoardSnapshots snapshots;

    public BoardController(BoardSnapshots snapshots) {
        this.snapshots = snapshots;
    }

    /** The board; with {@code view=players} as the players get it, for the GM with {@code map} too if that is hidden. */
    @GetMapping("/sessions/{sessionId}/board")
    public BoardSnapshot board(@PathVariable UUID sessionId,
                               @RequestParam(name = "view", required = false) String view,
                               @RequestParam(name = "map", required = false) UUID map,
                               Principal principal) {
        return snapshots.snapshot(Principals.from(principal), sessionId, "players".equals(view), map);
    }

    /**
     * GM only: a map as the players would get it with one more PC at ({@code x}, {@code y}) in board pixels,
     * for the GM's player view. Nothing is saved; the players get nothing new.
     */
    @GetMapping("/sessions/{sessionId}/maps/{mapId}/preview")
    public MapBoardDto previewMap(@PathVariable UUID sessionId, @PathVariable UUID mapId, @RequestParam double x,
                                  @RequestParam double y, Principal principal) {
        return snapshots.previewMap(Principals.from(principal), sessionId, mapId, x, y);
    }
}
