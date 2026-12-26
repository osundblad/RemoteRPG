package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** What the admins are told on Telegram of the campaigns a deleted account left without an owner. */
class OwnerlessNoticesTests {

    private final AdminChats admins = mock(AdminChats.class);
    private final TelegramMessages telegram = mock(TelegramMessages.class);
    private final OwnerlessNotices notices = new OwnerlessNotices(admins, telegram, "https://rpg.example.com/");

    @Test
    void everyAdminGetsOneMessage_withHowManyAndWhereTheyAre() {
        when(telegram.enabled()).thenReturn(true);
        when(admins.all()).thenReturn(List.of("1", "2"));

        notices.left(new CampaignsLeft(2));

        String text = """
                A user deleted their account and left 2 campaigns without an owner.
                Give to somebody or delete: https://rpg.example.com/#/admin""";
        verify(telegram).send("1", text);
        verify(telegram).send("2", text);
    }

    @Test
    void oneIsNotCounted_andWithoutAPublicAddressThereIsNoLink() {
        assertThat(new OwnerlessNotices(admins, telegram, "").text(1))
                .isEqualTo("A user deleted their account and left a campaign without an owner.");
    }

    @Test
    void withoutABotNobodyIsLookedUp_andAFailureIsNotTheDeletions() {
        notices.left(new CampaignsLeft(1));
        verify(admins, never()).all();

        when(telegram.enabled()).thenReturn(true);
        when(admins.all()).thenThrow(new DataAccessResourceFailureException("no connection"));
        assertThatCode(() -> notices.left(new CampaignsLeft(1))).doesNotThrowAnyException();
        verify(telegram, never()).send(anyString(), any());
    }
}
