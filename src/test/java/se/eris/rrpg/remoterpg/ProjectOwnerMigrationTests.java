package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import se.eris.rrpg.remoterpg.config.BeforeV86ProjectNames;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Table projects owned by an email go to the user with that email (V86), so they stay theirs when it changes; projects
 * of one name under emails that differ only in case are renamed first ({@link BeforeV86ProjectNames}).
 */
@Tag(TestTags.DOCKER)
class ProjectOwnerMigrationTests {

    @RegisterExtension
    static final MigrationDatabase db = new MigrationDatabase();

    /** Migrates {@code database} to {@code target} as the app does, with the guard before V86. */
    private static void migrateGuarded(MigrationDatabase database, String target) {
        database.migrate(target, new BeforeV86ProjectNames());
    }

    /**
     * Bob's projects as an old database may hold them, before V86: two called Loot under his email in another case,
     * besides his own Loot changed last and a Loot (2) of his, and two with the longest name a project may have.
     */
    private static void insertClashingProjects(MigrationDatabase database, String longName) throws Exception {
        database.execute("INSERT INTO app_user (id, email, status, created_at, last_signed_in_at, display_name) VALUES "
                + "('00000000-0000-0000-0000-0000000000b0', 'bob@example.com', 'APPROVED', now(), now(), 'Bob')");
        database.execute("INSERT INTO generator_project (id, owner_email, owner_name, name, created_at, updated_at)"
                + " VALUES ('00000000-0000-0000-0000-000000000001', 'bob@example.com', 'Bob', 'Loot', now(), now()), "
                + "('00000000-0000-0000-0000-000000000002', 'Bob@Example.com', 'Bob', 'Loot', now(),"
                + " now() - interval '1 day'), "
                + "('00000000-0000-0000-0000-000000000003', 'BOB@example.com', 'Bob', 'Loot', now(),"
                + " now() - interval '2 days'), "
                + "('00000000-0000-0000-0000-000000000004', 'bob@example.com', 'Bob', 'Loot (2)', now(), now()), "
                + "('00000000-0000-0000-0000-000000000005', 'bob@example.com', 'Bob', '" + longName + "', now(),"
                + " now()), "
                + "('00000000-0000-0000-0000-000000000006', 'Bob@example.com', 'Bob', '" + longName + "', now(),"
                + " now() - interval '1 day')");
    }

    @Test
    void projectsOfOneNameUnderEmailsDifferingInCase_areRenamedSoV86CanGiveThemToTheirUser() throws Exception {
        MigrationDatabase clashing = db.newDatabase();
        String longName = "x".repeat(100);
        migrateGuarded(clashing, "85");
        insertClashingProjects(clashing, longName);

        migrateGuarded(clashing, "86");

        assertThat(clashing.query("SELECT owner FROM generator_project", rs -> rs.getString(1)))
                .containsOnly("user:00000000-0000-0000-0000-0000000000b0");
        Map<String, String> names = clashing.queryMap("SELECT right(id::text, 1), name FROM generator_project");
        // The one changed last keeps its name; the others get the first numbers free, Loot (2) being taken
        assertThat(names).containsEntry("1", "Loot")
                .containsEntry("2", "Loot (3)")
                .containsEntry("3", "Loot (4)")
                .containsEntry("4", "Loot (2)")
                .containsEntry("5", longName)
                .containsEntry("6", "x".repeat(96) + " (2)");
    }

    @Test
    void withoutTheGuard_V86FailsOnSuchProjects() throws Exception {
        MigrationDatabase unguarded = db.newDatabase();
        unguarded.migrate("85");
        insertClashingProjects(unguarded, "y".repeat(100));

        assertThatThrownBy(() -> unguarded.migrate("86"))
                .hasStackTraceContaining("generator_project_name_unique");
    }

    @Test
    void projectsGoToTheUserWithTheirEmail() throws Exception {
        migrateGuarded(db, "85");
        // Two users once had Ann's email; the one who signed in last is her
        db.execute("INSERT INTO app_user (id, email, status, created_at, last_signed_in_at, display_name) VALUES "
                + "('00000000-0000-0000-0000-00000000000a', 'ann@example.com', 'APPROVED', now(), now(), 'Ann'), "
                + "('00000000-0000-0000-0000-00000000000b', 'ANN@example.com', 'APPROVED', now(),"
                + " now() - interval '1 day', 'Old Ann'), "
                + "('00000000-0000-0000-0000-00000000000c', null, 'APPROVED', now(), now(), 'Telegram Tim')");
        db.execute("INSERT INTO generator_project (id, owner_email, owner_name, name, created_at, updated_at) VALUES "
                + "(gen_random_uuid(), 'Ann@Example.com', 'Ann', 'Loot', now(), now()), "
                + "(gen_random_uuid(), 'user:00000000-0000-0000-0000-00000000000c', 'Tim', 'Names', now(), now()), "
                + "(gen_random_uuid(), 'local', 'GM', 'Weather', now(), now()), "
                + "(gen_random_uuid(), 'gone@example.com', 'Gone', 'Old', now(), now())");

        migrateGuarded(db, "86");

        Map<String, String> owners = db.queryMap("SELECT name, owner FROM generator_project");
        assertThat(owners).containsEntry("Loot", "user:00000000-0000-0000-0000-00000000000a")
                .containsEntry("Names", "user:00000000-0000-0000-0000-00000000000c")
                .containsEntry("Weather", "local")
                .containsEntry("Old", "gone@example.com");
    }
}
