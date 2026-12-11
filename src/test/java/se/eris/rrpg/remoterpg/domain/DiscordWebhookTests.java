package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

/** The webhook of a link the GM pastes: Discord's own links only, of any of its hosts, with a thread or without. */
class DiscordWebhookTests {

    private static final String TOKEN = "AbC-dEf_123456789012345678901234567890";

    @ParameterizedTest
    @CsvSource(delimiterString = " => ", value = {
            "https://discord.com/api/webhooks/1234567890/" + TOKEN + " => 1234567890",
            "https://discordapp.com/api/webhooks/1234567890/" + TOKEN + " => 1234567890",
            "https://ptb.discord.com/api/webhooks/1234567890/" + TOKEN + " => 1234567890",
            "https://canary.discord.com/api/webhooks/1234567890/" + TOKEN + " => 1234567890",
            "https://discord.com/api/v10/webhooks/1234567890/" + TOKEN + " => 1234567890",
            "https://discord.com/api/webhooks/1234567890/" + TOKEN + "/ => 1234567890",
            "'  https://discord.com/api/webhooks/1234567890/" + TOKEN + "  ' => 1234567890",
    })
    void aLinkOfDiscordsIsItsWebhook(String link, String id) {
        assertThat(DiscordWebhook.parse(link)).contains(new DiscordWebhook(id, TOKEN, null));
    }

    @ParameterizedTest
    @CsvSource(delimiterString = " => ", value = {
            "?thread_id=987654321 => 987654321",
            "?wait=true&thread_id=987654321 => 987654321",
            "?thread_id=987654321&wait=true => 987654321",
    })
    void aThreadOfTheChannelIsKept(String query, String threadId) {
        assertThat(DiscordWebhook.parse("https://discord.com/api/webhooks/1234567890/" + TOKEN + query))
                .contains(new DiscordWebhook("1234567890", TOKEN, threadId));
    }

    @Test
    void anotherQueryIsNoThread() {
        assertThat(DiscordWebhook.parse("https://discord.com/api/webhooks/1234567890/" + TOKEN + "?wait=true"))
                .contains(new DiscordWebhook("1234567890", TOKEN, null));
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {
            "http://discord.com/api/webhooks/1234567890/" + TOKEN,
            "https://evil.example/api/webhooks/1234567890/" + TOKEN,
            "https://discord.com.evil.example/api/webhooks/1234567890/" + TOKEN,
            "https://evil.example/discord.com/api/webhooks/1234567890/" + TOKEN,
            "https://user@discord.com/api/webhooks/1234567890/" + TOKEN,
            "https://discord.com:8443/api/webhooks/1234567890/" + TOKEN,
            "https://discord.com/api/webhooks/1234567890",
            "https://discord.com/api/webhooks/abc/" + TOKEN,
            "https://discord.com/api/webhooks/1234567890/short",
            "https://discord.com/api/webhooks/1234567890/" + TOKEN + "/github",
            "https://discord.com/api/webhooks/1234567890/" + TOKEN + "#x",
            "https://discord.com/channels/123/456",
            "discord.com/api/webhooks/1234567890/" + TOKEN,
    })
    void anythingElseIsNoWebhook(String link) {
        assertThat(DiscordWebhook.parse(link)).isEmpty();
    }

    @Test
    void itsTextLeavesTheTokenOut() {
        assertThat(new DiscordWebhook("1234567890", TOKEN, "42").toString())
                .isEqualTo("DiscordWebhook[1234567890, thread 42]")
                .doesNotContain(TOKEN);
        assertThat(new DiscordWebhook("1234567890", TOKEN, null)).hasToString("DiscordWebhook[1234567890]");
    }

    @Test
    void optionsMissingAreOn() {
        assertThat(DiscordOptions.DEFAULT).isEqualTo(new DiscordOptions(true, true));
        assertThat(new DiscordOptions(false, null)).isEqualTo(new DiscordOptions(false, true));
        assertThat(CampaignRules.DEFAULT.discord()).isEqualTo(DiscordOptions.DEFAULT);
    }
}
