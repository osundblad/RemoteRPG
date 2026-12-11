package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.domain.DiscordOptions;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** The messages posted in the campaigns' Discord channels, with every name in them written as it is. */
class DiscordTextsTests {

    private static final String GAME = "https://rpg.example.com";

    @ParameterizedTest
    @CsvSource(delimiterString = " => ", value = {
            "The Haunted Keep => The Haunted Keep",
            "**bold** _it_ ~~gone~~ => \\*\\*bold\\*\\* \\_it\\_ \\~\\~gone\\~\\~",
            "`code` | > quote => \\`code\\` \\| \\> quote",
            "[link](https://x.example) => \\[link\\]\\(https://x.example\\)",
            "<@123> <#456> => \\<@123\\> \\<\\#456\\>",
            // A line of @CsvSource that starts with # is a comment, so the heading comes second.
            "Act # Heading - list => Act \\# Heading \\- list",
            "back\\slash => back\\\\slash",
    })
    void namesAreWrittenAsTheyAre(String name, String written) {
        assertThat(DiscordTexts.plain(name)).isEqualTo(written);
    }

    @Test
    void aNameIsOnOneLine() {
        assertThat(DiscordTexts.plain(" Letter\nfrom\r\n the  duke ")).isEqualTo("Letter from the duke");
        assertThat(DiscordTexts.plain(null)).isEmpty();
    }

    @Test
    void theCampaignsNameIsWhoPosts() {
        assertThat(DiscordTexts.username("  The Haunted\nKeep ")).isEqualTo("The Haunted Keep");
        assertThat(DiscordTexts.username("x".repeat(80))).hasSize(80);
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"Discord nights", "Clyde's crypt", "everyone", "Here", "Me@home", "Room #4", "Act: 1",
            "Three ``` ticks"})
    void aNameDiscordRefusesLeavesTheWebhooksOwn(String campaign) {
        assertThat(DiscordTexts.username(campaign)).isNull();
        assertThat(DiscordTexts.username("x".repeat(81))).isNull();
    }

    @Test
    void theTestMessageSaysWhatWillBePosted() {
        assertThat(DiscordTexts.test("Keep", DiscordOptions.DEFAULT)).isEqualTo(
                "👋 **Keep** will post here when the GM announces a session, when the GM opens a handout for all the "
                        + "players and when it's the turn of a player who is away from the board.");
        assertThat(DiscordTexts.test("Keep", new DiscordOptions(false, true))).isEqualTo(
                "👋 **Keep** will post here when the GM announces a session and when it's the turn of a player who is "
                        + "away from the board.");
        assertThat(DiscordTexts.test("Keep", new DiscordOptions(false, false)))
                .isEqualTo("👋 **Keep** will post here when the GM announces a session.");
    }

    @Test
    void theSessionStartsWithALinkToTheGameAndMentions() {
        assertThat(DiscordTexts.sessionStarts("The *Keep*", GAME, List.of("111", "222"))).isEqualTo(
                "🎲 **The \\*Keep\\*** is starting. Open the game: https://rpg.example.com <@111> <@222>");
        assertThat(DiscordTexts.sessionStarts("Keep", null, List.of())).isEqualTo("🎲 **Keep** is starting.");
    }

    @Test
    void aHandoutIsToldByItsTitle() {
        assertThat(DiscordTexts.handout("Letter from the duke", GAME))
                .isEqualTo("📜 New handout: **Letter from the duke**. Read it in the game: https://rpg.example.com");
        assertThat(DiscordTexts.handout("Map_scrap", null)).isEqualTo("📜 New handout: **Map\\_scrap**.");
    }

    @Test
    void aTurnNamesThePcsAndTheirPlayers_mentioningThoseOnDiscord() {
        assertThat(DiscordTexts.turn(List.of("Vasana"), 2, List.of(new DiscordTexts.Player("Alice", "111")), GAME))
                .isEqualTo("⚔️ **Vasana**'s turn (round 2): Alice <@111>. Back to the game: https://rpg.example.com");
        assertThat(DiscordTexts.turn(List.of("Vasana", "Brom"), 1,
                List.of(new DiscordTexts.Player("Alice", "111"), new DiscordTexts.Player("Bob", null)), null))
                .isEqualTo("⚔️ **Vasana** and **Brom**: their turn (round 1): Alice <@111>, Bob.");
    }

    @Test
    void partsAreListedAsASentenceDoes() {
        assertThat(DiscordTexts.listed(List.of())).isEmpty();
        assertThat(DiscordTexts.listed(List.of("a"))).isEqualTo("a");
        assertThat(DiscordTexts.listed(List.of("a", "b"))).isEqualTo("a and b");
        assertThat(DiscordTexts.listed(List.of("a", "b", "c"))).isEqualTo("a, b and c");
    }
}
