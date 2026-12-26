package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;

import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/** Where the admins and superadmins with a Telegram sign-in are written to by the sign-in bot. */
@Component
class AdminChats {

    private final UserIdentityRepository identities;
    private final AppUserRepository users;
    private final Users access;

    AdminChats(UserIdentityRepository identities, AppUserRepository users, Users access) {
        this.identities = identities;
        this.users = users;
        this.access = access;
    }

    /** The Telegram chats of the admins and superadmins: one for each (the Telegram account they added first). */
    @NonNull Collection<String> all() {
        Map<UUID, String> chats = new LinkedHashMap<>();
        for (UserIdentity identity : identities.findByProvider(SignInProvider.TELEGRAM).stream()
                .sorted(Users.OLDEST_FIRST).toList()) {
            chats.putIfAbsent(identity.getUserId(), identity.getSubject());
        }
        return users.findAllById(chats.keySet()).stream()
                .filter(access::isAdmin)
                .map(user -> chats.get(user.getId()))
                .toList();
    }
}
