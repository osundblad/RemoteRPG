package se.eris.rrpg.remoterpg.service;

import jakarta.mail.MessagingException;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Component;

import java.io.UnsupportedEncodingException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Properties;
import java.util.concurrent.CompletableFuture;

/**
 * Sends emails through the mail server of the configuration ({@code rrpg.mail}, see README), always over an encrypted
 * connection. Without a mail server and an address to send from nothing is sent.
 * <p>
 * As a Telegram message ({@link TelegramMessages}), an email is sent on a virtual thread of its own, and a failure is
 * logged, never thrown. Spring's own mail settings ({@code spring.mail}) are not used: with them the server would count
 * as unwell while its mail server does not answer.
 */
@Slf4j
@Component
public class MailMessages {

    /** How long connecting to the mail server, and each of its answers, may take. */
    static final Duration TIMEOUT = Duration.ofSeconds(10);
    /** The port where the connection is encrypted from its start; on any other it is made so before anything is sent. */
    private static final int ENCRYPTED_PORT = 465;

    private final JavaMailSenderImpl sender;
    private final @Nullable InternetAddress from;

    @Autowired
    public MailMessages(@Value("${rrpg.mail.host:}") String host, @Value("${rrpg.mail.port:587}") int port,
                        @Value("${rrpg.mail.user:}") String user, @Value("${rrpg.mail.password:}") String password,
                        @Value("${rrpg.mail.from:}") String from) {
        this(host, port, user, password, from, true);
    }

    /** {@code encrypted} is false only for the tests, whose stand-in for a mail server speaks plainly. */
    MailMessages(String host, int port, String user, String password, String from, boolean encrypted) {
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
     * completes normally whether or not the mail server took the email.
     */
    public @NonNull CompletableFuture<Void> send(String to, String subject, String text) {
        if (!enabled()) {
            return CompletableFuture.completedFuture(null);
        }
        return CompletableFuture.runAsync(() -> mail(to, subject, text), command -> Thread.ofVirtual()
                .name("mail-message")
                .start(command));
    }

    private void mail(String to, String subject, String text) {
        try {
            MimeMessage message = sender.createMimeMessage();
            MimeMessageHelper mail = new MimeMessageHelper(message, StandardCharsets.UTF_8.name());
            mail.setFrom(from);
            mail.setTo(new InternetAddress(to, true));
            mail.setSubject(subject);
            mail.setText(text);
            // So that nobody's "I am away" answers it
            message.setHeader("Auto-Submitted", "auto-generated");
            sender.send(message);
        } catch (MessagingException | RuntimeException e) {
            // Neither the address nor the exception's message, which may hold it
            log.warn("Could not send an email: {}", e.getClass().getSimpleName());
        }
    }
}
