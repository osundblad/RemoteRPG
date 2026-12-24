package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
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
    /** A statement in the code that changes rows of one of the two tables. */
    private static final Pattern WRITES = Pattern.compile(
            "(?is)\\b(insert\\s+into|update|delete\\s+from|merge\\s+into|truncate(\\s+table)?)\\s+\\\"?"
                    + "(app_user|user_identity|AppUser|UserIdentity)\\b");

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

    /** The migrations write them too, before anything is served: those are left out. */
    @Test
    void noSqlInTheAppWritesTheirTables() throws IOException {
        try (Stream<Path> sources = Files.walk(MAIN)) {
            List<Path> writing = sources
                    .filter(path -> path.toString().endsWith(".java"))
                    .filter(path -> !path.startsWith(MAIN.resolve("db/migration")))
                    .filter(path -> WRITES.matcher(read(path)).find())
                    .toList();

            assertThat(writing).isEmpty();
        }
    }

    @Test
    void theCheckFindsAStatementThatWritesThem() {
        assertThat(WRITES.matcher("jdbc.update(\"update app_user set status = ?\")").find()).isTrue();
        assertThat(WRITES.matcher("\"delete from\\n user_identity where user_id = ?\"").find()).isFalse();
        assertThat(WRITES.matcher("\"delete from user_identity where user_id = ?\"").find()).isTrue();
        assertThat(WRITES.matcher("@Query(\"update AppUser u set u.admin = false\")").find()).isTrue();
        assertThat(WRITES.matcher("\"select u from AppUser u\"").find()).isFalse();
        assertThat(WRITES.matcher("users.update(actor, userId, request)").find()).isFalse();
    }

    private static String read(Path path) {
        try {
            return Files.readString(path);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }
}
