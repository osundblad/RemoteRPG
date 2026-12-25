package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Every user and every way to sign in as read at one moment, by what they are asked for by. None of them is changed:
 * a user is handed out as a copy ({@link AppUser#detachedCopy}), and users read again make new rows ({@link #with}).
 *
 * @param owners the ids of the users the ways to sign in are of, by the ways' own ids
 */
record UserRows(Map<UUID, AppUser> users, Map<Way, UserIdentity> ways, Map<UUID, List<UserIdentity>> waysOf,
                Map<UUID, UUID> owners) {

    /** An account at a provider, by the provider's own id for it. */
    record Way(SignInProvider provider, String subject) {

        static Way of(UserIdentity identity) {
            return new Way(identity.getProvider(), identity.getSubject());
        }
    }

    static UserRows of(List<AppUser> users, List<UserIdentity> identities) {
        return new UserRows(Map.of(), Map.of(), Map.of(), Map.of()).with(Set.of(), users, identities);
    }

    /** The id of the user the way to sign in with this id is of; null for one that is not here. */
    @Nullable UUID ownerOf(UUID wayId) {
        return owners.get(wayId);
    }

    /**
     * These rows with the users with the ids in {@code changed}, and their ways to sign in, replaced by the ones given:
     * all there are of them, so one who is not among them is gone.
     */
    UserRows with(Set<UUID> changed, Collection<AppUser> theirRows, Collection<UserIdentity> theirWays) {
        Map<UUID, AppUser> byId = new HashMap<>(users);
        Map<Way, UserIdentity> byWay = new HashMap<>(ways);
        Map<UUID, List<UserIdentity>> byUser = new HashMap<>(waysOf);
        Map<UUID, UUID> ownerOf = new HashMap<>(owners);
        for (UUID id : changed) {
            byId.remove(id);
            List<UserIdentity> before = byUser.remove(id);
            if (before != null) {
                before.forEach(way -> {
                    byWay.remove(Way.of(way));
                    ownerOf.remove(way.getId());
                });
            }
        }
        theirRows.forEach(user -> byId.put(user.getId(), user));
        for (UserIdentity way : theirWays) {
            byWay.put(Way.of(way), way);
            ownerOf.put(way.getId(), way.getUserId());
            byUser.computeIfAbsent(way.getUserId(), _ -> new ArrayList<>()).add(way);
        }
        return new UserRows(Collections.unmodifiableMap(byId), Collections.unmodifiableMap(byWay),
                Collections.unmodifiableMap(byUser), Collections.unmodifiableMap(ownerOf));
    }
}
