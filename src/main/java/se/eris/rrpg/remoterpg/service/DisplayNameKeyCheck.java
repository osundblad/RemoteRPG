package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;

import java.util.List;
import java.util.UUID;

/**
 * Checks at startup that every user's stored display name key is still what {@link DisplayNames#key} makes of their
 * name. The key is worked out with the running JDK's Unicode data, so a JDK with a newer Unicode version can make
 * another key of a stored name without a change to the code: the user with that name is then no longer found by it,
 * and a second user could take a name that shows the same. A mismatch is logged as a warning, with the count and the
 * users' ids (never their names), for whoever runs the server to work the keys out again; nothing is changed. Guests'
 * names keep no key, as they need not be unique.
 */
@Component
public class DisplayNameKeyCheck {

    private static final Logger LOG = LoggerFactory.getLogger(DisplayNameKeyCheck.class);

    private final AppUserRepository users;

    public DisplayNameKeyCheck(AppUserRepository users) {
        this.users = users;
    }

    /** Logs a warning when some users' stored keys are not what their names make now ({@link #staleKeys}). */
    @EventListener(ApplicationReadyEvent.class)
    public void checkStoredKeys() {
        List<UUID> stale = staleKeys();
        if (!stale.isEmpty()) {
            LOG.warn("Stored display name keys that are not what this JDK's Unicode data makes of the names (a JDK "
                    + "with another Unicode version?), so those users are not found by their names: {}, users {}. "
                    + "Work their keys out again.", stale.size(), stale);
        }
    }

    /** The ids of the users whose stored display name key is not {@link DisplayNames#key} of their name, in order. */
    @Transactional(readOnly = true)
    public @NonNull List<UUID> staleKeys() {
        return users.storedNames().stream()
                .filter(name -> !DisplayNames.key(name.displayName()).equals(name.displayNameKey()))
                .map(AppUserRepository.StoredName::id)
                .toList();
    }
}
