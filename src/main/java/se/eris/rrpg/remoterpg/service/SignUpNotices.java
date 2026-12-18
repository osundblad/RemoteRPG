package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;

import java.time.Clock;
import java.time.Duration;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * Tells the admins on Telegram that someone new waits for approval (see AccessControl.md): every admin and superadmin
 * with a Telegram sign-in gets a message from the sign-in bot ({@link TelegramMessages}), with a link to the Users
 * page when the server knows its public address ({@code rrpg.public-url}). At most one message per
 * {@code rrpg.auth.telegram.sign-up-interval} ({@link SignUpThrottle}): the sign-ups after the first wait, and are told
 * together once the interval has passed.
 */
@Component
public class SignUpNotices {

    /** How many of the sign-ups told together are named; the rest are counted. */
    static final int NAMED = 10;

    private final UserIdentityRepository identities;
    private final AppUserRepository users;
    private final Users access;
    private final TelegramMessages telegram;
    private final String publicUrl;
    private final SignUpThrottle throttle;

    @Autowired
    public SignUpNotices(UserIdentityRepository identities, AppUserRepository users, Users access,
                         TelegramMessages telegram, @Value("${rrpg.public-url:}") String publicUrl,
                         @Value("${rrpg.auth.telegram.sign-up-interval:10m}") Duration interval) {
        this(identities, users, access, telegram, publicUrl, interval, Clock.systemUTC());
    }

    SignUpNotices(UserIdentityRepository identities, AppUserRepository users, Users access, TelegramMessages telegram,
                  String publicUrl, Duration interval, Clock clock) {
        this.identities = identities;
        this.users = users;
        this.access = access;
        this.telegram = telegram;
        this.publicUrl = publicUrl == null ? "" : publicUrl.strip().replaceAll("/+$", "");
        this.throttle = new SignUpThrottle(interval, clock);
    }

    /**
     * Tells of the sign-up once it is committed, so a sign-in that fails tells nobody: at once after a quiet spell,
     * else with the others waiting ({@link #tellWaiting}).
     */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    @Transactional(propagation = Propagation.REQUIRES_NEW, readOnly = true)
    public void signedUp(Users.SignedUp signUp) {
        if (telegram.enabled()) {
            tell(throttle.offer(signUp));
        }
    }

    /** A user whose account was deleted before the admins were told of them is not told of at all. */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void accountDeleted(Users.AccountDeleted deleted) {
        throttle.forget(deleted.userId());
    }

    /** Tells of the sign-ups waiting, together, once the interval since the last message has passed. */
    @Scheduled(fixedDelay = 30_000)
    @Transactional(readOnly = true)
    public void tellWaiting() {
        tell(throttle.due());
    }

    private void tell(List<Users.SignedUp> signUps) {
        if (signUps.isEmpty()) {
            return;
        }
        String text = text(signUps);
        recipients().forEach(chatId -> telegram.send(chatId, text));
    }

    /** The Telegram chats of the admins and superadmins: one for each (their first Telegram account), if they have one. */
    private @NonNull Collection<String> recipients() {
        Map<UUID, String> chats = new LinkedHashMap<>();
        for (UserIdentity identity : identities.findByProvider(SignInProvider.TELEGRAM)) {
            chats.putIfAbsent(identity.getUserId(), identity.getSubject());
        }
        return users.findAllById(chats.keySet()).stream()
                .filter(access::isAdmin)
                .map(user -> chats.get(user.getId()))
                .toList();
    }

    /**
     * The message: who signed up, and how, and where to approve or block them. Several are listed, the first
     * {@link #NAMED} by name and the rest counted.
     */
    @NonNull String text(List<Users.SignedUp> signUps) {
        StringBuilder text = new StringBuilder();
        if (signUps.size() == 1) {
            text.append("New user waiting for approval: ").append(who(signUps.getFirst()));
        } else {
            text.append(signUps.size()).append(" new users waiting for approval:");
            signUps.stream().limit(NAMED).forEach(signUp -> text.append("\n- ").append(who(signUp)));
            if (signUps.size() > NAMED) {
                text.append("\n- and ").append(signUps.size() - NAMED).append(" more");
            }
        }
        if (!publicUrl.isEmpty()) {
            text.append("\nApprove or block: ").append(publicUrl).append("/#/admin/users");
        }
        return text.toString();
    }

    /** A sign-up as the message names it: the display name, how they signed in, and their verified email. */
    private static @NonNull String who(Users.SignedUp signUp) {
        String provider = signUp.provider().name().charAt(0)
                + signUp.provider().name().substring(1).toLowerCase(Locale.ROOT);
        return signUp.displayName() + " (signed in with " + provider
                + (signUp.email() == null ? "" : ", " + signUp.email()) + ")";
    }
}
