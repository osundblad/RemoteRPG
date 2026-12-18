package se.eris.rrpg.remoterpg.config;

import org.flywaydb.core.api.MigrationVersion;
import org.flywaydb.core.api.callback.Callback;
import org.flywaydb.core.api.callback.Context;
import org.flywaydb.core.api.callback.Event;
import org.jspecify.annotations.NonNull;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;

/**
 * Lets V86 run on a database that has table projects of the same name under emails that differ only in case
 * ("Bob@example.com" and "bob@example.com", both called "Loot"). V86 gives both to the one user with that email, which
 * the unique name per owner refuses, and the migration fails: only an old database can hold such projects (a backup
 * restored from before V86), since V86 has run everywhere else, and a deployed migration is never changed. So just
 * before V86 the projects that would clash are renamed: of each such set the one changed last keeps its name, and the
 * others get " (2)", " (3)" and so on, a name none of that user's projects has. Nothing happens on any other migration,
 * or when there is nothing to rename.
 */
@Component
public class BeforeV86ProjectNames implements Callback {

    private static final Logger log = LoggerFactory.getLogger(BeforeV86ProjectNames.class);

    private static final MigrationVersion V86 = MigrationVersion.fromVersion("86");

    /**
     * The projects that V86 would give to one user under a name another of them has, all but the one changed last, in
     * the order they are renamed: of one name, the one changed later first, so it gets the lower number.
     */
    private static final String CLASHING = """
            SELECT id, name, owner_key FROM (
                SELECT q.id, q.name, lower(q.owner_email) AS owner_key,
                       row_number() OVER (PARTITION BY lower(q.owner_email), q.name
                                          ORDER BY q.updated_at DESC, q.id) AS n
                FROM generator_project q
                WHERE lower(q.owner_email) IN (SELECT lower(email) FROM app_user WHERE email IS NOT NULL)) ranked
            WHERE n > 1
            ORDER BY owner_key, name, n""";

    /**
     * Renames each of {@link #CLASHING} to its name with the first free " (n)", cut to fit the 100 characters a name
     * may have. Free means that no project of that email (in any case) or of its users ("user:<id>") is called so,
     * those renamed already included.
     */
    private static final String RENAME = """
            DO $$
            DECLARE
                p RECORD;
                k INT;
                candidate VARCHAR(100);
            BEGIN
                FOR p IN %s
                LOOP
                    k := 2;
                    LOOP
                        candidate := left(p.name, 100 - length(' (' || k || ')')) || ' (' || k || ')';
                        EXIT WHEN NOT EXISTS (
                            SELECT 1 FROM generator_project q
                            WHERE q.name = candidate
                              AND (lower(q.owner_email) = p.owner_key
                                   OR q.owner_email IN (SELECT 'user:' || u.id FROM app_user u
                                                        WHERE lower(u.email) = p.owner_key)));
                        k := k + 1;
                    END LOOP;
                    UPDATE generator_project SET name = candidate WHERE id = p.id;
                END LOOP;
            END $$""".formatted(CLASHING);

    @Override
    public boolean supports(Event event, Context context) {
        return event == Event.BEFORE_EACH_MIGRATE && context.getMigrationInfo() != null
                && V86.equals(context.getMigrationInfo().getVersion());
    }

    /** In V86's own transaction, so a failed V86 leaves the names as they were. */
    @Override
    public boolean canHandleInTransaction(Event event, Context context) {
        return true;
    }

    @Override
    public void handle(Event event, Context context) {
        try (Statement statement = context.getConnection().createStatement()) {
            int clashing = 0;
            try (ResultSet rs = statement.executeQuery("SELECT count(*) FROM (" + CLASHING + ") c")) {
                if (rs.next()) {
                    clashing = rs.getInt(1);
                }
            }
            if (clashing == 0) {
                return;
            }
            statement.execute(RENAME);
            log.warn("Renamed {} table projects whose names clashed under emails that differ only in case, so that V86 "
                    + "can give them to their user", clashing);
        } catch (SQLException e) {
            throw new IllegalStateException("Could not rename the table projects that V86 would make clash", e);
        }
    }

    @Override
    public @NonNull String getCallbackName() {
        return "Rename table projects that V86 would make clash";
    }
}
