package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.List;

/**
 * Calendar files (iCalendar, RFC 5545) of planned sessions: a feed that calendars subscribe to, or a file with one
 * event to download. Times are written in UTC, so no time zone needs describing; each event keeps one id ({@code UID})
 * and a sequence number that grows when its time changes, so a calendar replaces the copy it has. A cancelled session
 * is kept, cancelled, and says so in its title too, as some calendars show a subscribed event's status nowhere.
 */
final class IcsCalendar {

    /** How often a calendar is asked to fetch a feed again; Apple's and Outlook's may, Google's does as it likes. */
    private static final String REFRESH = "PT1H";
    private static final DateTimeFormatter UTC = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'")
            .withZone(ZoneOffset.UTC);
    /** The longest line, in bytes, before it is folded onto the next. */
    private static final int MAX_LINE = 75;
    private static final String CRLF = "\r\n";

    private IcsCalendar() {
    }

    /**
     * A planned session as an event.
     *
     * @param uid         its id, the same for as long as it exists
     * @param stamp       when it last changed in any way
     * @param summary     its title, the campaign's name
     * @param description its text: the note and the game's address; null for none
     * @param url         the game's address; null when not known
     */
    record Event(String uid, Instant stamp, Instant start, Instant end, int sequence, String summary,
                 String description, String url, boolean cancelled) {
    }

    /** A feed with the events, under the calendar's name. */
    static @NonNull String feed(String name, List<Event> events) {
        StringBuilder out = new StringBuilder();
        begin(out);
        line(out, "X-WR-CALNAME:" + text(name));
        line(out, "NAME:" + text(name));
        line(out, "REFRESH-INTERVAL;VALUE=DURATION:" + REFRESH);
        line(out, "X-PUBLISHED-TTL:" + REFRESH);
        events.forEach(event -> event(out, event));
        line(out, "END:VCALENDAR");
        return out.toString();
    }

    /** A file with one event. */
    static @NonNull String single(Event event) {
        StringBuilder out = new StringBuilder();
        begin(out);
        event(out, event);
        line(out, "END:VCALENDAR");
        return out.toString();
    }

    private static void begin(StringBuilder out) {
        line(out, "BEGIN:VCALENDAR");
        line(out, "VERSION:2.0");
        line(out, "PRODID:-//RemoteRPG//Sessions//EN");
        line(out, "CALSCALE:GREGORIAN");
        line(out, "METHOD:PUBLISH");
    }

    private static void event(StringBuilder out, Event event) {
        line(out, "BEGIN:VEVENT");
        line(out, "UID:" + text(event.uid()));
        line(out, "DTSTAMP:" + UTC.format(event.stamp()));
        line(out, "LAST-MODIFIED:" + UTC.format(event.stamp()));
        line(out, "DTSTART:" + UTC.format(event.start()));
        line(out, "DTEND:" + UTC.format(event.end()));
        line(out, "SEQUENCE:" + event.sequence());
        line(out, "STATUS:" + (event.cancelled() ? "CANCELLED" : "CONFIRMED"));
        line(out, "SUMMARY:" + text(event.cancelled() ? "Cancelled: " + event.summary() : event.summary()));
        if (event.description() != null && !event.description().isBlank()) {
            line(out, "DESCRIPTION:" + text(event.description()));
        }
        if (event.url() != null) {
            line(out, "URL:" + event.url().replaceAll("[\\r\\n]", ""));
        }
        line(out, "TRANSP:OPAQUE");
        line(out, "END:VEVENT");
    }

    /** A text value: backslashes, semicolons, commas and line breaks escaped. */
    static String text(String value) {
        return value.replace("\\", "\\\\")
                .replace(";", "\\;")
                .replace(",", "\\,")
                .replace("\r\n", "\\n")
                .replace("\n", "\\n")
                .replace("\r", "\\n");
    }

    /**
     * A content line, folded onto lines of at most {@link #MAX_LINE} bytes (the leading space of each further line
     * included), never inside a character.
     */
    static void line(StringBuilder out, String content) {
        int bytes = 0;
        int i = 0;
        while (i < content.length()) {
            int codePoint = content.codePointAt(i);
            int size = new String(Character.toChars(codePoint)).getBytes(StandardCharsets.UTF_8).length;
            if (bytes + size > MAX_LINE) {
                out.append(CRLF).append(' ');
                bytes = 1;
            }
            out.appendCodePoint(codePoint);
            bytes += size;
            i += Character.charCount(codePoint);
        }
        out.append(CRLF);
    }
}
