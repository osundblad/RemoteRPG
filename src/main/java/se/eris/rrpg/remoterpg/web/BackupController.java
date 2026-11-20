package se.eris.rrpg.remoterpg.web;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.BackupState;
import se.eris.rrpg.remoterpg.dto.BackupStatus;
import se.eris.rrpg.remoterpg.service.Backups;

import java.security.Principal;

/** The database backups, for superadmins only (see AccessControl.md and README, "Backups"). */
@RestController
@RequestMapping("/api/admin/backup")
public class BackupController {

    /** Where the backups should go. */
    public record DestinationRequest(BackupState.Destination destination) {
    }

    private final Backups backups;
    private final AdminAccess access;

    public BackupController(Backups backups, AdminAccess access) {
        this.backups = backups;
        this.access = access;
    }

    @GetMapping
    public BackupStatus status(Principal principal) {
        requireSuperadmin(principal);
        return backups.status();
    }

    @PutMapping("/destination")
    public BackupStatus setDestination(@RequestBody DestinationRequest body, Principal principal) {
        requireSuperadmin(principal);
        return backups.setDestination(body.destination());
    }

    /** Asks for a backup now, besides the nightly one. */
    @PostMapping("/now")
    public BackupStatus backUpNow(Principal principal) {
        requireSuperadmin(principal);
        return backups.requestNow();
    }

    private void requireSuperadmin(Principal principal) {
        if (!access.superadmin(principal)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only a superadmin may manage the backups");
        }
    }
}
