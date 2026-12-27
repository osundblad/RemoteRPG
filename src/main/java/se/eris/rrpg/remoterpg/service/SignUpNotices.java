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

import java.time.Clock;
import java.time.Duration;
import java.util.List;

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

    private final AdminChats admins;
    private final TelegramMessages telegram;
    private final String publicUrl;
    private final SignUpThrottle throttle;

    @Autowired
    public SignUpNotices(AdminChats admins, TelegramMessages telegram, @Value("${rrpg.public-url:}") String publicUrl,
                         @Value("${rrpg.auth.telegram.sign-up-interval:10m}") Duration interval) {
        this(admins, telegram, publicUrl, interval, Clock.systemUTC());
    }

    SignUpNotices(AdminChats admins, TelegramMessages telegram, String publicUrl, Duration interval, Clock clock) {
        this.admins = admins;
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
        admins.all().forEach(chatId -> telegram.send(chatId, text));
    }

    /**
     * The message: who signed up, and how, and where to approve or block them. Several are listed, the first
     * {@link #NAMED} by name and the rest counted. Each line starts with a word of the bot's, which keeps it going from
     * left to right whatever the name is written in.
     */
    @NonNull String text(List<Users.SignedUp> signUps) {
        StringBuilder text = new StringBuilder();
        if (signUps.size() == 1) {
            text.append("New user waiting for approval: ").append(who(signUps.getFirst()));
        } else {
            text.append(signUps.size()).append(" new users waiting for approval:");
            signUps.stream().limit(NAMED).forEach(signUp -> text.append("\n- User ").append(who(signUp)));
            if (signUps.size() > NAMED) {
                text.append("\n- and ").append(signUps.size() - NAMED).append(" more");
            }
        }
        if (!publicUrl.isEmpty()) {
            text.append("\nApprove or block: ").append(publicUrl).append("/#/admin/users");
        }
        return text.toString();
    }

    /**
     * A sign-up as the message names it: the display name, how they signed in, and their verified email. The name is
     * of their choosing, so it is told as {@link TelegramTexts} says; an email Telegram could take for something
     * else is left to the Users page, and the message says so.
     */
    private static @NonNull String who(Users.SignedUp signUp) {
        String email = "";
        if (signUp.email() != null) {
            email = TelegramTexts.isPlainEmail(signUp.email()) ? ", " + signUp.email()
                    : ", email: see the Users page";
        }
        return TelegramTexts.quoted(signUp.displayName()) + " (signed in with " + signUp.provider().label() + email
                + ")";
    }
}
