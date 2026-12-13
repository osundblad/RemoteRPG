package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.domain.DiscordOptions;

import java.time.Instant;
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
                "👋 **Keep** will post here when the GM announces a session, when the GM plans, moves or cancels a "
                        + "session, the day before a session, when the GM opens a handout for all the players and when "
                        + "it's the turn of a player who is away from the board.");
        assertThat(DiscordTexts.test("Keep", new DiscordOptions(false, true, DiscordOptions.SessionReminders.TWO_HOURS)))
                .isEqualTo("👋 **Keep** will post here when the GM announces a session, when the GM plans, moves or "
                        + "cancels a session, two hours before a session and when it's the turn of a player who is "
                        + "away from the board.");
        assertThat(DiscordTexts.test("Keep", new DiscordOptions(false, false, DiscordOptions.SessionReminders.BOTH)))
                .isEqualTo("👋 **Keep** will post here when the GM announces a session, when the GM plans, moves or "
                        + "cancels a session and the day before a session and two hours before it.");
        assertThat(DiscordTexts.test("Keep", new DiscordOptions(false, false, DiscordOptions.SessionReminders.NONE)))
                .isEqualTo("👋 **Keep** will post here when the GM announces a session and when the GM plans, moves "
                        + "or cancels a session.");
    }

    /** 2026-12-20 18:00 UTC: 19:00 in Stockholm. */
    private static final Instant FRIDAY = Instant.parse("2026-12-20T18:00:00Z");
    private static final Instant SATURDAY = Instant.parse("2026-12-21T17:00:00Z");

    @Test
    void timesAreDiscordsOwnSoEachReaderSeesTheirClock() {
        assertThat(DiscordTexts.time(FRIDAY, 'F')).isEqualTo("<t:1797789600:F>");
        assertThat(DiscordTexts.time(FRIDAY, 'R')).isEqualTo("<t:1797789600:R>");
    }

    @Test
    void aPlannedSessionSaysWhenWithTheNoteAsASentence() {
        assertThat(DiscordTexts.sessionPlanned(FRIDAY, "Chapter 3: the *crypt*", GAME)).isEqualTo(
                "📅 Next session: **<t:1797789600:F>** (<t:1797789600:R>). Chapter 3: the \\*crypt\\*. "
                        + "Open the game: https://rpg.example.com");
        assertThat(DiscordTexts.sessionPlanned(FRIDAY, "Bring snacks!", null))
                .isEqualTo("📅 Next session: **<t:1797789600:F>** (<t:1797789600:R>). Bring snacks!");
        assertThat(DiscordTexts.sessionPlanned(FRIDAY, null, null))
                .isEqualTo("📅 Next session: **<t:1797789600:F>** (<t:1797789600:R>).");
    }

    @Test
    void aMovedSessionSaysTheNewTimeAndTheOld() {
        assertThat(DiscordTexts.sessionMoved(FRIDAY, SATURDAY, null, GAME)).isEqualTo(
                "📅 Session moved: now **<t:1797872400:F>** (<t:1797872400:R>), not <t:1797789600:f>. "
                        + "Open the game: https://rpg.example.com");
    }

    @Test
    void aCancelledSessionSaysWhatComesNext() {
        assertThat(DiscordTexts.sessionCancelled(FRIDAY, null))
                .isEqualTo("📅 The session of <t:1797789600:F> is cancelled. No new date yet.");
        assertThat(DiscordTexts.sessionCancelled(FRIDAY, SATURDAY)).isEqualTo(
                "📅 The session of <t:1797789600:F> is cancelled. Next session: **<t:1797872400:F>**.");
    }

    @Test
    void aPlayerWhoCantMakeItIsNamedAsTheyAre() {
        assertThat(DiscordTexts.cantMakeIt("Bo_b", FRIDAY))
                .isEqualTo("📅 **Bo\\_b** can't make it on <t:1797789600:F>.");
        assertThat(DiscordTexts.canMakeIt("Bo", FRIDAY))
                .isEqualTo("📅 **Bo** can make it on <t:1797789600:F> after all.");
    }

    @Test
    void aReminderNamesTheCampaign_asAChannelMayHaveMore() {
        assertThat(DiscordTexts.reminder("The Keep", FRIDAY, GAME)).isEqualTo(
                "⏰ **The Keep** starts <t:1797789600:R>, at <t:1797789600:t>. Open the game: https://rpg.example.com");
        assertThat(DiscordTexts.reminder("Keep", FRIDAY, null))
                .isEqualTo("⏰ **Keep** starts <t:1797789600:R>, at <t:1797789600:t>.");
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

    @Test
    void aRecapIsPostedWithItsTitleAndItsTextAsMarkdown() {
        assertThat(DiscordTexts.recap("Recap of *Sun* 20 Dec", "We found the **crypt**.\n\n- a key", GAME))
                .isEqualTo("📜 **Recap of \\*Sun\\* 20 Dec**\n\nWe found the **crypt**.\n\n- a key");
    }

    @Test
    void aRecapWithoutTextLinksToTheGame() {
        assertThat(DiscordTexts.recap("Recap of Sun 20 Dec", "  ", GAME))
                .isEqualTo("📜 **Recap of Sun 20 Dec**\nRead it in the game: " + GAME);
        assertThat(DiscordTexts.recap("Recap of Sun 20 Dec", null, null)).isEqualTo("📜 **Recap of Sun 20 Dec**");
    }

    @Test
    void aLongRecapIsCutBetweenWordsToWhatAMessageHolds_withALinkToTheRest() {
        String text = "word ".repeat(1000).strip();

        String posted = DiscordTexts.recap("Recap", text, GAME);

        assertThat(posted).hasSizeLessThanOrEqualTo(DiscordClient.MAX_CONTENT)
                .hasSizeGreaterThan(DiscordClient.MAX_CONTENT - 20)
                .startsWith("📜 **Recap**\n\nword word")
                .endsWith(" word…\n\nRead the rest in the game: " + GAME);
        assertThat(DiscordTexts.recap("Recap", "x".repeat(3000), null))
                .hasSizeLessThanOrEqualTo(DiscordClient.MAX_CONTENT)
                .endsWith("x…\n\nRead the rest in the game.");
    }
}
