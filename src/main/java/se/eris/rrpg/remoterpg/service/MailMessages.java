package se.eris.rrpg.remoterpg.service;

import jakarta.mail.MessagingException;
import jakarta.mail.internet.AddressException;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.MailAuthenticationException;
import org.springframework.mail.MailException;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Component;

import java.io.UnsupportedEncodingException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Properties;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.BooleanSupplier;

/**
 * Sends emails through the mail server of the configuration ({@code rrpg.mail}, see docs/configuration.md), always over
 * an encrypted connection. Without a mail server and an address to send from nothing is sent.
 * <p>
 * As a Telegram message ({@link TelegramMessages}), an email is sent on a virtual thread of its own, a few at once at
 * most, and so many in a day ({@link MailLimit}); a failure is logged, never thrown, and the email sent once more
 * later. Spring's own mail settings ({@code spring.mail}) are not used: with them the server would count as unwell
 * while its mail server does not answer.
 */
@Slf4j
@Component
public class MailMessages {

    /**
     * The user an email is about, which decides how many are sent within a day ({@link MailLimit}): whether an admin
     * has approved them, when they signed up, whether it tells of a way to sign in that was added to them, whether it
     * goes to the address of the oldest way concerned that is emailed, which somebody else is the least likely to have
     * added, and whether it tells whoever has a way that was there for some time that it is {@code gone}.
     */
    public record About(UUID userId, boolean approved, Instant since, boolean added, boolean toOldest,
                        boolean gone) {
    }

    /** How long connecting to the mail server, and each of its answers, may take. */
    static final Duration TIMEOUT = Duration.ofSeconds(10);
    /** How long sending one may take in all, however slowly the mail server answers. */
    static final Duration DEADLINE = Duration.ofSeconds(30);
    /** The port where the connection is encrypted from its start; on others it is made so before anything is sent. */
    private static final int ENCRYPTED_PORT = 465;

    /** How many are sent at the same moment. */
    private static final int AT_ONCE = 4;

    private final Semaphore turns = new Semaphore(AT_ONCE, true);
    private final List<Duration> waits;
    private final Duration deadline;
    private final MailLimit limit;
    private final JavaMailSenderImpl sender;
    private final @Nullable InternetAddress from;

    @Autowired
    public MailMessages(@Value("${rrpg.mail.host:}") String host, @Value("${rrpg.mail.port:587}") int port,
                        @Value("${rrpg.mail.user:}") String user, @Value("${rrpg.mail.password:}") String password,
                        @Value("${rrpg.mail.from:}") String from,
                        @Value("${rrpg.mail.most-a-day:200}") int mostADay) {
        this(host, port, user, password, from, true, Attempts.WAITS, DEADLINE,
                new MailLimit(mostADay, Clock.systemUTC()));
    }

    /** {@code encrypted} is false only for the tests, whose stand-in for a mail server speaks plainly. */
    MailMessages(String host, int port, String user, String password, String from, boolean encrypted,
                 List<Duration> waits, Duration deadline, MailLimit limit) {
        this.limit = limit;
        this.waits = waits;
        this.deadline = deadline;
        this.from = host.isBlank() ? null : address(from.strip());
        this.sender = new JavaMailSenderImpl();
        sender.setHost(host.strip());
        sender.setPort(port);
        sender.setDefaultEncoding(StandardCharsets.UTF_8.name());
        if (!user.isBlank()) {
            sender.setUsername(user.strip());
            sender.setPassword(password);
        }
        Properties settings = sender.getJavaMailProperties();
        settings.setProperty("mail.smtp.auth", String.valueOf(!user.isBlank()));
        if (encrypted) {
            settings.setProperty(port == ENCRYPTED_PORT ? "mail.smtp.ssl.enable" : "mail.smtp.starttls.required",
                    "true");
            settings.setProperty("mail.smtp.ssl.checkserveridentity", "true");
        }
        // One the server took is sent, whatever it says to the goodbye after it: or it would be sent again
        settings.setProperty("mail.smtp.quitwait", "false");
        for (String wait : new String[]{"connectiontimeout", "timeout", "writetimeout"}) {
            settings.setProperty("mail.smtp." + wait, String.valueOf(TIMEOUT.toMillis()));
        }
    }

    /** The address to send from ("RemoteRPG <noreply@example.com>"); null when there is none, or it is no address. */
    private static @Nullable InternetAddress address(String from) {
        try {
            if (!from.isEmpty()) {
                InternetAddress address = new InternetAddress(from, true);
                return new InternetAddress(address.getAddress(), address.getPersonal(), StandardCharsets.UTF_8.name());
            }
            log.error("No emails are sent: RRPG_MAIL_HOST is set, but not RRPG_MAIL_FROM");
        } catch (MessagingException | UnsupportedEncodingException e) {
            log.error("No emails are sent: RRPG_MAIL_FROM is not an email address");
        }
        return null;
    }

    /** Whether a mail server is configured, so emails are sent. */
    public boolean enabled() {
        return from != null;
    }

    /**
     * Sends the text to the address, in the background; done at once when no mail server is configured. The future
     * completes normally whether or not the mail server took the email. One it does not take is tried again for a day,
     * as long as {@code wanted} (asked before each attempt, on another thread) says that it is still to be sent. Of
     * the day's limit it takes its place at once, so that those sent one after the other have theirs in that order; one
     * that finds no mail server asks for a place anew at its next attempt, in no order.
     */
    public @NonNull CompletableFuture<Void> send(String to, String subject, String text, About about,
                                                 BooleanSupplier wanted) {
        if (!enabled()) {
            return CompletableFuture.completedFuture(null);
        }
        MailLimit.Email email = new MailLimit.Email(to, about);
        limit.take(email);
        return CompletableFuture.runAsync(() -> {
            if (!Attempts.make(() -> mail(email, to, subject, text), wanted, waits)) {
                log.warn("An email is given up: it could not be sent for a day");
            }
            // One that cannot be written, or was not wanted any more, never got to the mail server
            limit.giveBack(email);
        }, command -> Thread.ofVirtual().name("mail-message").start(command));
    }

    /**
     * Returns whether there is no more to do: the mail server took the email, or it cannot be written. One past the
     * day's limit is tried again later, as one the server does not take.
     */
    private boolean mail(MailLimit.Email email, String to, String subject, String text) {
        try {
            MimeMessage message = sender.createMimeMessage();
            MimeMessageHelper mail = new MimeMessageHelper(message, StandardCharsets.UTF_8.name());
            mail.setFrom(from);
            mail.setTo(single(to));
            mail.setSubject(subject);
            mail.setText(text);
            // So that nobody's "I am away" answers it
            message.setHeader("Auto-Submitted", "auto-generated");
            turns.acquireUninterruptibly();
            try {
                return sendWithinLimit(email, message);
            } finally {
                turns.release();
            }
        } catch (MessagingException | RuntimeException e) {
            // Neither the address nor the exception's message, which may hold it
            log.warn("Could not send an email: {}", e.getClass().getSimpleName());
            return e instanceof MessagingException;
        }
    }

    /**
     * The address, when it is one and nothing more: neither a group of them nor one with a name. Nor one with a letter
     * outside ASCII, of which the mail library sends a part only, which makes it somebody else's address.
     */
    private static InternetAddress single(String to) throws AddressException {
        InternetAddress address = new InternetAddress(to, true);
        if (address.isGroup() || !to.equals(address.getAddress()) || !to.chars().allMatch(c -> c > ' ' && c < 127)) {
            throw new AddressException("Not one address");
        }
        return address;
    }

    /** Sends it, unless too many were sent today; returns whether it was sent. */
    private boolean sendWithinLimit(MailLimit.Email email, MimeMessage message) {
        if (!limit.take(email)) {
            return false;
        }
        try {
            sendInTime(message);
            limit.reached(email);
            return true;
        } catch (MailException e) {
            if (neverConnected(e)) {
                limit.giveBack(email);
            } else {
                limit.reached(email);
            }
            throw e;
        }
    }

    /**
     * Whether the mail server did not even let us in: any other failure may have come after it took the email. Then
     * what failed is the connection, for each message the same; a goodbye that fails after a refusal has a cause of
     * its own.
     */
    static boolean neverConnected(MailException e) {
        return e instanceof MailAuthenticationException
                || e instanceof MailSendException failed && failed.getCause() instanceof MessagingException
                && failed.getFailedMessages().containsValue(failed.getCause());
    }

    /** Sends it on a thread of its own, whose interruption closes the connection when it takes too long. */
    private void sendInTime(MimeMessage message) {
        FutureTask<Void> sending = new FutureTask<>(() -> sender.send(message), null);
        Thread.ofVirtual().name("mail-connection").start(sending);
        try {
            sending.get(deadline.toMillis(), TimeUnit.MILLISECONDS);
        } catch (ExecutionException e) {
            throw e.getCause() instanceof MailException refused ? refused : new MailSendException("Not sent", e);
        } catch (TimeoutException e) {
            throw new MailSendException("The mail server is too slow", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new MailSendException("Stopped", e);
        } finally {
            sending.cancel(true);
        }
    }
}
