package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.data.jpa.repository.Modifying;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.UserChangeListener;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;

import jakarta.persistence.EntityListeners;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The users kept in memory are let go when a user or a way to sign in is written as an entity
 * ({@link UserChangeListener}). So nothing in the app may write those tables another way, which nobody would be told
 * of: no statement of a repository's own that changes rows, and no SQL that names the tables.
 */
class UserWritersTests {

    private static final Path MAIN = Path.of("src/main/java");
    /** A quote as the code has it in a string, or none. */
    private static final String QUOTE = "\\\\?\"?";
    /** A statement in the code that changes rows of one of the two tables. */
    private static final Pattern WRITES = Pattern.compile(
            "(?is)\\b(insert\\s+into|update|delete(\\s+from)?|merge\\s+into|truncate(\\s+table)?)(\\s+only)?\\s+"
                    + "(" + QUOTE + "\\w+" + QUOTE + "\\.)?" + QUOTE
                    + "(app_user|user_identity|AppUser|UserIdentity)\\b");
    /** Deletes with one statement, of which no entity listener is told. */
    private static final Pattern IN_BATCH = Pattern.compile("\\bdelete\\w*InBatch\\b");
    private static final Pattern THEIR_REPOSITORIES = Pattern.compile("\\b(AppUser|UserIdentity)Repository\\b");

    @Test
    void bothEntitiesTellOfTheirChanges() {
        for (Class<?> entity : List.of(AppUser.class, UserIdentity.class)) {
            assertThat(entity.getAnnotation(EntityListeners.class)).as(entity.getSimpleName()).isNotNull()
                    .satisfies(listeners -> assertThat(listeners.value()).contains(UserChangeListener.class));
        }
    }

    @Test
    void theirRepositoriesChangeNoRowsWithStatementsOfTheirOwn() {
        for (Class<?> repository : List.of(AppUserRepository.class, UserIdentityRepository.class)) {
            assertThat(Arrays.stream(repository.getDeclaredMethods())
                    .filter(method -> method.isAnnotationPresent(Modifying.class)))
                    .as(repository.getSimpleName()).isEmpty();
        }
    }

    private static boolean writes(String source) {
        return WRITES.matcher(source).find()
                || IN_BATCH.matcher(source).find() && THEIR_REPOSITORIES.matcher(source).find();
    }

    /** The migrations write them too, before anything is served: those are left out. */
    @Test
    void noSqlInTheAppWritesTheirTables() throws IOException {
        try (Stream<Path> sources = Files.walk(MAIN)) {
            List<Path> writing = sources
                    .filter(path -> path.toString().endsWith(".java"))
                    .filter(path -> !path.startsWith(MAIN.resolve("db/migration")))
                    .filter(path -> writes(read(path)))
                    .toList();

            assertThat(writing).isEmpty();
        }
    }

    @Test
    void theCheckFindsAStatementThatWritesThem() {
        assertThat(writes("jdbc.update(\"update app_user set status = ?\")")).isTrue();
        assertThat(writes("\"delete from\\n user_identity where user_id = ?\"")).isFalse();
        assertThat(writes("\"delete from user_identity where user_id = ?\"")).isTrue();
        assertThat(writes("@Query(\"update AppUser u set u.admin = false\")")).isTrue();
        assertThat(writes("@Query(\"delete AppUser u where u.id = :id\")")).isTrue();
        assertThat(writes("\"update only app_user set admin = true\"")).isTrue();
        assertThat(writes("\"insert into public.app_user (id) values (?)\"")).isTrue();
        assertThat(writes("\"delete from only \\\"public\\\".\\\"user_identity\\\"\"")).isTrue();
        assertThat(writes("\"update \\\"app_user\\\" set admin = true\"".replace("\\", ""))).isTrue();
        assertThat(writes("\"truncate table user_identity\"")).isTrue();
        assertThat(writes("\"select u from AppUser u\"")).isFalse();
        assertThat(writes("users.update(actor, userId, request)")).isFalse();
    }

    @ParameterizedTest
    @ValueSource(strings = {"deleteAllInBatch()", "deleteAllInBatch(all)", "deleteAllByIdInBatch(ids)",
            "deleteInBatch(all)"})
    void theCheckFindsADeleteOfManyInOneStatement(String call) {
        assertThat(writes("private final AppUserRepository users; void all() { users." + call + "; }")).isTrue();
        assertThat(writes("private final UserIdentityRepository ways; void all() { ways." + call + "; }")).isTrue();
        assertThat(writes("private final NoteRepository notes; void all() { notes." + call + "; }")).isFalse();
    }

    private static String read(Path path) {
        try {
            return Files.readString(path);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }
}
