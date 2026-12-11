package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.domain.DiscordOptions;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * The messages the campaigns post in their Discord channels, as Discord's Markdown. The names in them (a campaign's,
 * a handout's title, a PC's or player's) are written as they are, never read as Markdown, a mention or a link; the
 * mentions are those the message names on purpose, which {@link DiscordClient} lets through alone.
 */
final class DiscordTexts {

    /** The characters Discord's Markdown gives a meaning: written with a backslash before them. */
    private static final Pattern MARKDOWN = Pattern.compile("([\\\\*_~`|>\\[\\]()#<-])");
    private static final Pattern LINE_BREAKS = Pattern.compile("\\s+");
    /** The longest name Discord posts under. */
    static final int MAX_USERNAME = 80;

    private DiscordTexts() {
    }

    /** A player in a message: their name, and their Discord id when they sign in with Discord (else null). */
    record Player(String name, String discordId) {
    }

    /** The text as it is, on one line, with Discord's Markdown characters escaped. */
    static String plain(String text) {
        String line = LINE_BREAKS.matcher(text == null ? "" : text).replaceAll(" ").strip();
        return MARKDOWN.matcher(line).replaceAll("\\\\$1");
    }

    /**
     * The name to post under, the campaign's; null when Discord would refuse it (too long, or with a word Discord
     * keeps for itself), which posts under the webhook's own name.
     */
    static String username(String campaignName) {
        String name = LINE_BREAKS.matcher(campaignName == null ? "" : campaignName).replaceAll(" ").strip();
        String lower = name.toLowerCase(Locale.ROOT);
        boolean refused = name.isEmpty() || name.length() > MAX_USERNAME || lower.contains("discord")
                || lower.contains("clyde") || lower.equals("everyone") || lower.equals("here")
                || name.contains("@") || name.contains("#") || name.contains(":") || name.contains("```");
        return refused ? null : name;
    }

    /** A mention of a Discord user. */
    static String mention(String discordId) {
        return "<@" + discordId + ">";
    }

    /** The test message: what the campaign posts, as its options say. */
    static String test(String campaign, DiscordOptions options) {
        List<String> when = new ArrayList<>();
        when.add("when the GM announces a session");
        if (options.handouts()) {
            when.add("when the GM opens a handout for all the players");
        }
        if (options.turnPings()) {
            when.add("when it's the turn of a player who is away from the board");
        }
        return "👋 **" + plain(campaign) + "** will post here " + listed(when) + ".";
    }

    /** The session is starting, mentioning the players who are not on the board yet. */
    static String sessionStarts(String campaign, String gameUrl, List<String> mentionIds) {
        StringBuilder text = new StringBuilder("🎲 **").append(plain(campaign)).append("** is starting.");
        if (gameUrl != null) {
            text.append(" Open the game: ").append(gameUrl);
        }
        mentionIds.forEach(id -> text.append(' ').append(mention(id)));
        return text.toString();
    }

    /** A handout the GM opened for all the players. */
    static String handout(String title, String gameUrl) {
        return "📜 New handout: **" + plain(title) + "**."
                + (gameUrl == null ? "" : " Read it in the game: " + gameUrl);
    }

    /** It is the PC's (or PCs') turn, in the round, and its players are away from the board. */
    static String turn(List<String> pcs, int round, List<Player> players, String gameUrl) {
        String names = listed(pcs.stream().map(pc -> "**" + plain(pc) + "**").toList());
        String who = String.join(", ", players.stream()
                .map(p -> plain(p.name()) + (p.discordId() == null ? "" : " " + mention(p.discordId())))
                .toList());
        return "⚔️ " + names + (pcs.size() == 1 ? "'s turn" : ": their turn") + " (round " + round + "): " + who
                + "." + (gameUrl == null ? "" : " Back to the game: " + gameUrl);
    }

    /** The parts as a sentence lists them: "a", "a and b", "a, b and c". */
    static String listed(List<String> parts) {
        if (parts.size() <= 1) {
            return String.join("", parts);
        }
        return String.join(", ", parts.subList(0, parts.size() - 1)) + " and " + parts.getLast();
    }
}
