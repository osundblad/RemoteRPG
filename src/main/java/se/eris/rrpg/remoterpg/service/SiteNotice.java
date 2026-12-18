package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.Timestamp;
import java.time.Instant;

/**
 * The notice the admins put at the top of the home page for everybody, such as an evening the server will be down or
 * a change to the terms of use: plain text, {@value #MAX_LENGTH} characters at most; none while it is empty. Kept in
 * the database ({@code site_notice}) and, as every visit of the home page asks for it, in this server's memory too
 * (one instance, see CLAUDE.md).
 */
@Service
public class SiteNotice {

    public static final int MAX_LENGTH = 500;

    private final JdbcTemplate jdbc;
    /** The connections come with auto-commit off (see application.yaml): a change is written in a transaction. */
    private final TransactionTemplate transaction;
    /** The text as last read or written; null until first asked for. */
    private volatile @Nullable String text;

    public SiteNotice(JdbcTemplate jdbc, PlatformTransactionManager transactions) {
        this.jdbc = jdbc;
        this.transaction = new TransactionTemplate(transactions);
    }

    /** The notice; null when there is none. */
    public @Nullable String current() {
        String known = text;
        if (known == null) {
            known = jdbc.queryForObject("select text from site_notice where id = 1", String.class);
            text = known;
        }
        return known == null || known.isEmpty() ? null : known;
    }

    /**
     * Puts up the notice, trimmed, or takes it down (blank or null). 400 when it is longer than
     * {@value #MAX_LENGTH} characters. Returns it as {@link #current} will.
     */
    public synchronized String set(@Nullable String notice) {
        String trimmed = notice == null ? "" : notice.strip();
        if (trimmed.length() > MAX_LENGTH) {
            throw Errors.badRequest("A notice is at most " + MAX_LENGTH + " characters");
        }
        transaction.executeWithoutResult(_ -> jdbc.update(
                "update site_notice set text = ?, updated_at = ? where id = 1", trimmed, Timestamp.from(Instant.now())));
        text = trimmed; // once written, so a failure leaves the notice as it was
        return current();
    }
}
