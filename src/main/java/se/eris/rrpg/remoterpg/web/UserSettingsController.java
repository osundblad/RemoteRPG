package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.jspecify.annotations.NonNull;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.UserSettings;
import se.eris.rrpg.remoterpg.dto.UserSettingsChange;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.UserSettingsService;

import java.util.UUID;

/**
 * The signed-in user's own settings that follow them to every device, from the Settings page and the board (see
 * {@link UserSettings}). A guest keeps theirs in the browser.
 */
@RestController
@RequestMapping("/api/me/settings")
public class UserSettingsController {

    private final UserAccess access;
    private final UserSettingsService settings;

    public UserSettingsController(UserAccess access, UserSettingsService settings) {
        this.access = access;
        this.settings = settings;
    }

    /** The settings: {@code newCampaignTools} null while the user has chosen none. */
    @GetMapping
    public UserSettings get(HttpServletRequest request) {
        return settings.get(me(request));
    }

    /** Saves the settings and gives them back as stored. */
    @PutMapping
    public UserSettings save(@Valid @RequestBody UserSettingsChange change, HttpServletRequest request) {
        return settings.save(me(request), change);
    }

    /** The signed-in user's id; 401 when nobody (or a blocked user) is signed in. */
    private @NonNull UUID me(HttpServletRequest request) {
        return access.currentSignIn(request)
                .filter(signedIn -> signedIn.user() != null)
                .map(signedIn -> signedIn.user().getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in first"));
    }
}
