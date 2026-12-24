package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Every user and every way to sign in as read at one moment, by what they are asked for by. None of them is changed:
 * a user is handed out as a copy ({@link AppUser#detachedCopy}).
 */
record UserRows(Map<UUID, AppUser> users, Map<Way, UserIdentity> ways, Map<UUID, List<UserIdentity>> waysOf) {

    /** An account at a provider, by the provider's own id for it. */
    record Way(SignInProvider provider, String subject) {
    }

    static UserRows of(List<AppUser> users, List<UserIdentity> identities) {
        Map<UUID, AppUser> byId = new HashMap<>();
        users.forEach(user -> byId.put(user.getId(), user));
        Map<Way, UserIdentity> ways = new HashMap<>();
        Map<UUID, List<UserIdentity>> waysOf = new HashMap<>();
        for (UserIdentity identity : identities) {
            ways.put(new Way(identity.getProvider(), identity.getSubject()), identity);
            waysOf.computeIfAbsent(identity.getUserId(), _ -> new ArrayList<>()).add(identity);
        }
        return new UserRows(Map.copyOf(byId), Map.copyOf(ways), Map.copyOf(waysOf));
    }
}
