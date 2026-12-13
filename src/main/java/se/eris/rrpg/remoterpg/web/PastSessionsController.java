package se.eris.rrpg.remoterpg.web;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.dto.DeleteLogRequest;
import se.eris.rrpg.remoterpg.dto.DeletedLogDto;
import se.eris.rrpg.remoterpg.dto.PastSessionDto;
import se.eris.rrpg.remoterpg.dto.PastSessionLogDto;
import se.eris.rrpg.remoterpg.dto.RestoreLogRequest;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.PastSessions;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** A campaign's past sessions: their rolls and fights as each member may see them, and the GM deleting them. */
@RestController
@RequestMapping("/api")
public class PastSessionsController {

    private final PastSessions pastSessions;

    public PastSessionsController(PastSessions pastSessions) {
        this.pastSessions = pastSessions;
    }

    /** The campaign's past sessions of the last year, the latest first. */
    @GetMapping("/sessions/{sessionId}/past-sessions")
    public List<PastSessionDto> list(@PathVariable UUID sessionId, ParticipantPrincipal actor) {
        return pastSessions.list(actor, sessionId);
    }

    /** The log of the past session from {@code from} up to {@code to} (ISO-8601 times). */
    @GetMapping("/sessions/{sessionId}/past-sessions/log")
    public PastSessionLogDto log(@PathVariable UUID sessionId, @RequestParam Instant from, @RequestParam Instant to,
                                 ParticipantPrincipal actor) {
        return pastSessions.log(actor, sessionId, from, to);
    }

    /** GM: deletes a past session's log (its rolls and fights; a recap stays). */
    @PostMapping("/sessions/{sessionId}/past-sessions/delete")
    public DeletedLogDto delete(@PathVariable UUID sessionId, @RequestBody DeleteLogRequest request,
                                ParticipantPrincipal actor) {
        return pastSessions.delete(actor, sessionId, request);
    }

    /** GM: puts back a log deleted a moment ago (Undo). */
    @PostMapping("/sessions/{sessionId}/past-sessions/restore")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void restore(@PathVariable UUID sessionId, @RequestBody RestoreLogRequest request,
                        ParticipantPrincipal actor) {
        pastSessions.restore(actor, sessionId, request);
    }
}
