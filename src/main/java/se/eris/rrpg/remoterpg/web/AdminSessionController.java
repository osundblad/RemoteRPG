package se.eris.rrpg.remoterpg.web;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.dto.AdminSessionDto;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.security.Principal;
import java.util.List;
import java.util.UUID;

/** Administration of all campaigns. Every operation is restricted to authenticated game masters. */
@RestController
@RequestMapping("/api/admin/sessions")
public class AdminSessionController {

    private final SessionService sessions;

    public AdminSessionController(SessionService sessions) {
        this.sessions = sessions;
    }

    @GetMapping
    public List<AdminSessionDto> list(Principal principal) {
        return sessions.listAll(Principals.from(principal));
    }

    @DeleteMapping("/{sessionId}")
    public void delete(@PathVariable UUID sessionId, Principal principal) {
        sessions.delete(Principals.from(principal), sessionId);
    }
}
