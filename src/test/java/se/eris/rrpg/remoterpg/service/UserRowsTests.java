package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Users read again take the place of the ones they were, in everything they are looked up by. */
class UserRowsTests {

    private final UUID ann = UUID.randomUUID();
    private final UUID bo = UUID.randomUUID();
    private final UserIdentity annsGoogle = new UserIdentity(ann, SignInProvider.GOOGLE, "ann");
    private final UserIdentity annsDiscord = new UserIdentity(ann, SignInProvider.DISCORD, "ann");
    private final UserIdentity bosGoogle = new UserIdentity(bo, SignInProvider.GOOGLE, "bo");
    private final UserRows rows = UserRows.of(List.of(user(ann), user(bo)),
            List.of(annsGoogle, annsDiscord, bosGoogle));

    private static AppUser user(UUID id) {
        AppUser user = mock(AppUser.class);
        when(user.getId()).thenReturn(id);
        return user;
    }

    private static UserRows.Way key(UserIdentity way) {
        return UserRows.Way.of(way);
    }

    @Test
    void aUserReadAgainTakesTheirPlace_andTheOthersStay() {
        AppUser again = user(ann);
        UserIdentity telegram = new UserIdentity(ann, SignInProvider.TELEGRAM, "ann");

        UserRows after = rows.with(Set.of(ann), List.of(again), List.of(annsGoogle, telegram));

        assertThat(after.users()).hasSize(2).containsEntry(ann, again).containsEntry(bo, rows.users().get(bo));
        assertThat(after.ways()).containsOnlyKeys(key(annsGoogle), key(telegram), key(bosGoogle));
        assertThat(after.waysOf().get(ann)).containsExactly(annsGoogle, telegram);
        assertThat(after.waysOf().get(bo)).containsExactly(bosGoogle);
        assertThat(after.ownerOf(annsDiscord.getId())).as("taken away").isNull();
        assertThat(after.ownerOf(telegram.getId())).isEqualTo(ann);
        assertThat(rows.ways()).as("the rows as they were").containsKey(key(annsDiscord)).hasSize(3);
    }

    @Test
    void aUserWhoIsNotFoundIsGone_withTheirWaysToSignIn() {
        UserRows after = rows.with(Set.of(ann), List.of(), List.of());

        assertThat(after.users()).containsOnlyKeys(bo);
        assertThat(after.ways()).containsOnlyKeys(key(bosGoogle));
        assertThat(after.waysOf()).containsOnlyKeys(bo);
        assertThat(after.owners()).containsOnlyKeys(bosGoogle.getId());
    }

    @Test
    void aWayToSignInThatMovedIsTheOtherUsersAlone() {
        UserIdentity moved = mock(UserIdentity.class);
        when(moved.getId()).thenReturn(annsDiscord.getId());
        when(moved.getUserId()).thenReturn(bo);
        when(moved.getProvider()).thenReturn(SignInProvider.DISCORD);
        when(moved.getSubject()).thenReturn("ann");

        UserRows after = rows.with(Set.of(ann, bo), List.of(user(ann), user(bo)),
                List.of(moved, annsGoogle, bosGoogle));

        assertThat(after.ways()).hasSize(3).containsEntry(key(annsDiscord), moved);
        assertThat(after.waysOf().get(ann)).containsExactly(annsGoogle);
        assertThat(after.waysOf().get(bo)).containsExactlyInAnyOrder(moved, bosGoogle);
        assertThat(after.ownerOf(annsDiscord.getId())).isEqualTo(bo);
    }
}
