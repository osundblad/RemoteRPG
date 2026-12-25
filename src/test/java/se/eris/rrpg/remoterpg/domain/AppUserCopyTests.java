package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.time.Instant;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The copy of a user that is handed out of the users kept in memory has every column of the user, and is saved as a
 * change of the stored user, not as a new one.
 */
class AppUserCopyTests {

    private static AppUser user() {
        AppUser user = new AppUser("someone@example.com", "Some One", "Someone");
        user.setStatus(UserStatus.APPROVED);
        user.setAdmin(true);
        user.setTimesBlocked(3);
        user.setLastSignedInAt(Instant.parse("2026-12-24T10:00:00Z"));
        user.setSettings(new UserSettings(Set.of(BoardTool.DRAW), false));
        return user;
    }

    /** By its fields, so that a column added later is not forgotten in the copy. */
    @Test
    void theCopyHasEveryFieldOfTheUser() throws IllegalAccessException {
        AppUser user = user();

        AppUser copy = user.detachedCopy();

        assertThat(copy).isNotSameAs(user);
        for (Field field : AppUser.class.getDeclaredFields()) {
            if (Modifier.isStatic(field.getModifiers())) {
                continue;
            }
            field.setAccessible(true);
            assertThat(field.get(user)).as(field.getName()).isNotNull().isNotEqualTo(false).isNotEqualTo(0);
            assertThat(field.get(copy)).as(field.getName()).isEqualTo(field.get(user));
        }
    }

    @Test
    void theCopyIsAStoredUser_whateverTheOneItWasMadeOf() {
        AppUser neverSaved = user();
        assertThat(neverSaved.isNew()).isTrue();

        assertThat(neverSaved.detachedCopy().isNew()).isFalse();
    }

    @Test
    void changingTheCopyLeavesTheUserAsItWas() {
        AppUser user = user();

        AppUser copy = user.detachedCopy();
        copy.setStatus(UserStatus.BLOCKED);
        copy.setDisplayName("Another");

        assertThat(user.getStatus()).isEqualTo(UserStatus.APPROVED);
        assertThat(user.getDisplayName()).isEqualTo("Someone");
        assertThat(user.getDisplayNameKey()).isNotEqualTo(copy.getDisplayNameKey());
    }
}
