package se.eris.rrpg.remoterpg.web;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.LoginDetails;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.service.BoardLoads;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.DiceRolls;

import java.security.Principal;
import java.util.List;
import java.util.UUID;

/**
 * The board as the caller sees it (see BoardSnapshots), and for the GM a map as the players would see it from a spot.
 */
@RestController
@RequestMapping("/api")
public class BoardController {

    private final BoardSnapshots snapshots;
    private final DiceRolls diceRolls;
    private final BoardLoads loads;

    public BoardController(BoardSnapshots snapshots, DiceRolls diceRolls, BoardLoads loads) {
        this.loads = loads;
        this.snapshots = snapshots;
        this.diceRolls = diceRolls;
    }

    /**
     * The board; with {@code view=players} as the players get it, for the GM with {@code map} too if that is hidden.
     */
    @GetMapping("/sessions/{sessionId}/board")
    public BoardSnapshot board(@PathVariable UUID sessionId,
                               @RequestParam(name = "view", required = false) String view,
                               @RequestParam(name = "map", required = false) UUID map,
                               ParticipantPrincipal actor, Principal user) {
        UUID signedIn = Principals.detailsOf(user).map(LoginDetails::signedInUserId).orElse(null);
        return loads.of(actor.participantId(),
                () -> snapshots.snapshot(actor, signedIn, sessionId, "players".equals(view), map));
    }

    /**
     * The dice log as on the board, oldest first: the latest rolls the caller may see, with {@code view=players} as the
     * players get them. Asked for again when rolls were deleted or put back.
     */
    @GetMapping("/sessions/{sessionId}/rolls")
    public List<RollDto> rolls(@PathVariable UUID sessionId,
                               @RequestParam(name = "view", required = false) String view,
                               ParticipantPrincipal actor) {
        Authorization.requireMember(actor, sessionId);
        return diceRolls.visibleTo(actor, sessionId, "players".equals(view));
    }

    /**
     * GM only: a map as the players would get it with one more PC at ({@code x}, {@code y}) in board pixels,
     * for the GM's player view. Nothing is saved; the players get nothing new.
     */
    @GetMapping("/sessions/{sessionId}/maps/{mapId}/preview")
    public MapBoardDto previewMap(@PathVariable UUID sessionId, @PathVariable UUID mapId, @RequestParam double x,
                                  @RequestParam double y, ParticipantPrincipal actor) {
        return loads.of(actor.participantId(), () -> snapshots.previewMap(actor, sessionId, mapId, x, y));
    }
}
