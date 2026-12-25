package se.eris.rrpg.remoterpg.service;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.BoardTool;
import se.eris.rrpg.remoterpg.domain.UserSettings;
import se.eris.rrpg.remoterpg.dto.UserSettingsChange;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;

import java.util.UUID;

/** A signed-in user's own settings that follow them to every device (see {@link UserSettings}). */
@Service
@Transactional
public class UserSettingsService {

    private final AppUserRepository users;

    public UserSettingsService(AppUserRepository users) {
        this.users = users;
    }

    /** The user's settings; {@link UserSettings#NONE} for those they have not chosen. */
    @Transactional(readOnly = true)
    public UserSettings get(UUID userId) {
        return require(users.findById(userId).orElse(null)).getSettings();
    }

    /**
     * Saves the settings of the Settings page, keeping the user's others, the user read locked so that an admin's
     * change made meanwhile is not undone, and gives them back as stored.
     */
    public UserSettings save(UUID userId, UserSettingsChange change) {
        AppUser user = require(users.findLockedById(userId).orElse(null));
        user.setSettings(user.getSettings().withNewCampaignTools(BoardTool.named(change.newCampaignTools())));
        return user.getSettings();
    }

    /** Saves whether the user is told on Telegram when the server cannot use its database, keeping their others. */
    public void saveOutageMessages(UUID userId, boolean wanted) {
        AppUser user = require(users.findLockedById(userId).orElse(null));
        user.setSettings(user.getSettings().withOutageMessages(wanted));
    }

    private static AppUser require(AppUser user) {
        if (user == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in first");
        }
        return user;
    }
}
