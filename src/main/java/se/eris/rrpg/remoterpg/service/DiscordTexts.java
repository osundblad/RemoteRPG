package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.DiscordOptions;

import java.time.Instant;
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
    static @NonNull String plain(@Nullable String text) {
        String line = LINE_BREAKS.matcher(text == null ? "" : text).replaceAll(" ").strip();
        return MARKDOWN.matcher(line).replaceAll("\\\\$1");
    }

    /**
     * The name to post under, the campaign's; null when Discord would refuse it (too long, or with a word Discord
     * keeps for itself), which posts under the webhook's own name.
     */
    static @Nullable String username(@Nullable String campaignName) {
        String name = LINE_BREAKS.matcher(campaignName == null ? "" : campaignName).replaceAll(" ").strip();
        String lower = name.toLowerCase(Locale.ROOT);
        boolean refused = name.isEmpty() || name.length() > MAX_USERNAME || lower.contains("discord")
                || lower.contains("clyde") || lower.equals("everyone") || lower.equals("here")
                || name.contains("@") || name.contains("#") || name.contains(":") || name.contains("```");
        return refused ? null : name;
    }

    /** A mention of a Discord user. */
    static @NonNull String mention(String discordId) {
        return "<@" + discordId + ">";
    }

    /** The test message: what the campaign posts, as its options say. */
    static @NonNull String test(String campaign, DiscordOptions options) {
        List<String> when = new ArrayList<>();
        when.add("when the GM announces a session");
        when.add("when the GM plans, moves or cancels a session");
        switch (options.reminders()) {
            case DAY_BEFORE -> when.add("the day before a session");
            case TWO_HOURS -> when.add("two hours before a session");
            case BOTH -> when.add("the day before a session and two hours before it");
            case NONE -> {
                // no reminders
            }
        }
        if (options.handouts()) {
            when.add("when the GM opens a handout for all the players");
        }
        if (options.turnPings()) {
            when.add("when it's the turn of a player who is away from the board");
        }
        return "👋 **" + plain(campaign) + "** will post here " + listed(when) + ".";
    }

    /** The session is starting, mentioning the players who are not on the board yet. */
    static @NonNull String sessionStarts(String campaign, @Nullable String gameUrl, List<String> mentionIds) {
        StringBuilder text = new StringBuilder("🎲 **").append(plain(campaign)).append("** is starting.");
        if (gameUrl != null) {
            text.append(" Open the game: ").append(gameUrl);
        }
        mentionIds.forEach(id -> text.append(' ').append(mention(id)));
        return text.toString();
    }

    /** A handout the GM opened for all the players. */
    static @NonNull String handout(String title, @Nullable String gameUrl) {
        return "📜 New handout: **" + plain(title) + "**."
                + (gameUrl == null ? "" : " Read it in the game: " + gameUrl);
    }

    /**
     * A recap shown to the players: its title, and its text (Markdown, as Discord shows it too), cut to what a message
     * holds with a link to read the rest in the game.
     */
    static String recap(String title, @Nullable String text, @Nullable String gameUrl) {
        String head = "📜 **" + plain(title) + "**";
        String body = text == null ? "" : text.strip();
        String rest = gameUrl == null ? "Read the rest in the game." : "Read the rest in the game: " + gameUrl;
        if (body.isEmpty()) {
            return head + (gameUrl == null ? "" : "\n" + "Read it in the game: " + gameUrl);
        }
        String whole = head + "\n\n" + body;
        if (whole.length() <= DiscordClient.MAX_CONTENT) {
            return whole;
        }
        int room = DiscordClient.MAX_CONTENT - head.length() - rest.length() - "\n\n…\n\n".length();
        String cut = body.substring(0, Math.max(0, room));
        int space = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf('\n'));
        if (space > room - 200) {
            cut = cut.substring(0, space);
        }
        return head + "\n\n" + cut.stripTrailing() + "…\n\n" + rest;
    }

    /** It is the PC's (or PCs') turn, in the round, and its players are away from the board. */
    static @NonNull String turn(List<String> pcs, int round, List<Player> players, @Nullable String gameUrl) {
        String names = listed(pcs.stream().map(pc -> "**" + plain(pc) + "**").toList());
        String who = String.join(", ", players.stream()
                .map(p -> plain(p.name()) + (p.discordId() == null ? "" : " " + mention(p.discordId())))
                .toList());
        return "⚔️ " + names + (pcs.size() == 1 ? "'s turn" : ": their turn") + " (round " + round + "): " + who
                + "." + (gameUrl == null ? "" : " Back to the game: " + gameUrl);
    }

    /** A session planned, with the GM's note. */
    static @NonNull String sessionPlanned(Instant start, String note, String gameUrl) {
        return "📅 Next session: **" + time(start, 'F') + "** (" + time(start, 'R') + ")." + note(note)
                + open(gameUrl);
    }

    /** A session moved to another time. */
    static @NonNull String sessionMoved(Instant from, Instant to, String note, String gameUrl) {
        return "📅 Session moved: now **" + time(to, 'F') + "** (" + time(to, 'R') + "), not " + time(from, 'f') + "."
                + note(note) + open(gameUrl);
    }

    /** A session cancelled, with the next one planned; null when there is none. */
    static @NonNull String sessionCancelled(Instant start, @Nullable Instant next) {
        return "📅 The session of " + time(start, 'F') + " is cancelled."
                + (next == null ? " No new date yet." : " Next session: **" + time(next, 'F') + "**.");
    }

    /** A player can't make a session. */
    static @NonNull String cantMakeIt(String player, Instant start) {
        return "📅 **" + plain(player) + "** can't make it on " + time(start, 'F') + ".";
    }

    /** A player who said they couldn't make a session can after all. */
    static @NonNull String canMakeIt(String player, Instant start) {
        return "📅 **" + plain(player) + "** can make it on " + time(start, 'F') + " after all.";
    }

    /** A session is coming: named by its campaign, as a channel may have more than one. */
    static @NonNull String reminder(String campaign, Instant start, String gameUrl) {
        return "⏰ **" + plain(campaign) + "** starts " + time(start, 'R') + ", at " + time(start, 't') + "."
                + open(gameUrl);
    }

    /**
     * A time as Discord shows it to each reader, in their own time zone: in a style, F the day and time in full, f
     * shorter, t the time alone, R how long until (or since).
     */
    static @NonNull String time(Instant at, char style) {
        return "<t:" + at.getEpochSecond() + ":" + style + ">";
    }

    /** The GM's note as a sentence after the rest; nothing for none. */
    private static @NonNull String note(String note) {
        String text = plain(note);
        if (text.isEmpty()) {
            return "";
        }
        return " " + text + (text.matches(".*[.!?]$") ? "" : ".");
    }

    /** The link to the game after the rest; nothing when the server's address is not known. */
    private static @NonNull String open(@Nullable String gameUrl) {
        return gameUrl == null ? "" : " Open the game: " + gameUrl;
    }

    /** The parts as a sentence lists them: "a", "a and b", "a, b and c". */
    static @NonNull String listed(List<String> parts) {
        if (parts.size() <= 1) {
            return String.join("", parts);
        }
        return String.join(", ", parts.subList(0, parts.size() - 1)) + " and " + parts.getLast();
    }
}
