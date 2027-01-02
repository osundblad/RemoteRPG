package se.eris.rrpg.remoterpg.web;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.domain.BackupState;
import se.eris.rrpg.remoterpg.dto.BackupStatus;
import se.eris.rrpg.remoterpg.service.Backups;

import java.security.Principal;

/** The database backups, for superadmins only (see AccessControl.md and docs/production.md, "Backups"). */
@RestController
@RequestMapping("/api/admin/backup")
public class BackupController {

    /** Where the backups should go. */
    public record DestinationRequest(BackupState.Destination destination) {
    }

    private final Backups backups;
    private final Authorization authorization;

    public BackupController(Backups backups, Authorization authorization) {
        this.backups = backups;
        this.authorization = authorization;
    }

    @GetMapping
    public BackupStatus status(Principal principal) {
        authorization.requireSuperadmin(principal);
        return backups.status();
    }

    @PutMapping("/destination")
    public BackupStatus setDestination(@RequestBody DestinationRequest body, Principal principal) {
        authorization.requireSuperadmin(principal);
        return backups.setDestination(body.destination());
    }

    /** Asks for a backup now, besides the nightly one. */
    @PostMapping("/now")
    public BackupStatus backUpNow(Principal principal) {
        authorization.requireSuperadmin(principal);
        return backups.requestNow();
    }

}
