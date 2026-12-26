package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;

import java.util.List;
import java.util.stream.IntStream;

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
    void everyAdminGetsOneMessage_namingThemAndWhereTheyAre() {
        when(telegram.enabled()).thenReturn(true);
        when(admins.all()).thenReturn(List.of("1", "2"));

        notices.left(new CampaignsLeft(List.of("The River", "Old test")));

        String text = """
                A user deleted their account and left 2 campaigns without an owner: The River, Old test.
                Give to somebody or delete: https://rpg.example.com/#/admin""";
        verify(telegram).send("1", text);
        verify(telegram).send("2", text);
    }

    @Test
    void oneIsNotCounted_andManyAreNotAllNamed() {
        OwnerlessNotices nowhere = new OwnerlessNotices(admins, telegram, "");

        assertThat(nowhere.text(List.of("The River")))
                .isEqualTo("A user deleted their account and left a campaign without an owner: The River.");
        assertThat(nowhere.text(IntStream.rangeClosed(1, 12).mapToObj(i -> "C" + i).toList()))
                .contains("left 12 campaigns").endsWith("C9, C10 and 2 more.").doesNotContain("C11");
    }

    @Test
    void withoutABotNobodyIsLookedUp_andAFailureIsNotTheDeletions() {
        notices.left(new CampaignsLeft(List.of("The River")));
        verify(admins, never()).all();

        when(telegram.enabled()).thenReturn(true);
        when(admins.all()).thenThrow(new DataAccessResourceFailureException("no connection"));
        assertThatCode(() -> notices.left(new CampaignsLeft(List.of("The River")))).doesNotThrowAnyException();
        verify(telegram, never()).send(anyString(), any());
    }
}
