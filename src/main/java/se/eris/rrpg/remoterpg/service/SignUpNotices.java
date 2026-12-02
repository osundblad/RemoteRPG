package se.eris.rrpg.remoterpg.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;

import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * Tells the admins on Telegram that someone new waits for approval (see AccessControl.md): every admin and superadmin
 * with a Telegram sign-in gets a message from the sign-in bot ({@link TelegramMessages}), with a link to the Users
 * page when the server knows its public address ({@code rrpg.public-url}).
 */
@Component
public class SignUpNotices {

    private final UserIdentityRepository identities;
    private final AppUserRepository users;
    private final Users access;
    private final TelegramMessages telegram;
    private final String publicUrl;

    public SignUpNotices(UserIdentityRepository identities, AppUserRepository users, Users access,
                         TelegramMessages telegram, @Value("${rrpg.public-url:}") String publicUrl) {
        this.identities = identities;
        this.users = users;
        this.access = access;
        this.telegram = telegram;
        this.publicUrl = publicUrl == null ? "" : publicUrl.strip().replaceAll("/+$", "");
    }

    /** Sends the message once the sign-in is committed, so a sign-in that fails tells nobody. */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    @Transactional(propagation = Propagation.REQUIRES_NEW, readOnly = true)
    public void signedUp(Users.SignedUp signUp) {
        if (!telegram.enabled()) {
            return;
        }
        String text = text(signUp);
        recipients().forEach(chatId -> telegram.send(chatId, text));
    }

    /** The Telegram chats of the admins and superadmins: one for each (their first Telegram account), if they have one. */
    private Collection<String> recipients() {
        Map<UUID, String> chats = new LinkedHashMap<>();
        for (UserIdentity identity : identities.findByProvider(SignInProvider.TELEGRAM)) {
            chats.putIfAbsent(identity.getUserId(), identity.getSubject());
        }
        return users.findAllById(chats.keySet()).stream()
                .filter(access::isAdmin)
                .map(user -> chats.get(user.getId()))
                .toList();
    }

    /** The message: who signed up, and how, and where to approve or block them. */
    String text(Users.SignedUp signUp) {
        String provider = signUp.provider().name().charAt(0)
                + signUp.provider().name().substring(1).toLowerCase(Locale.ROOT);
        StringBuilder text = new StringBuilder("New user waiting for approval: ")
                .append(signUp.displayName())
                .append(" (signed in with ").append(provider);
        if (signUp.email() != null) {
            text.append(", ").append(signUp.email());
        }
        text.append(')');
        if (!publicUrl.isEmpty()) {
            text.append("\nApprove or block: ").append(publicUrl).append("/#/admin/users");
        }
        return text.toString();
    }
}
