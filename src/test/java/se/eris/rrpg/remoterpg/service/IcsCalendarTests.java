package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** Calendar files of planned sessions, as RFC 5545 has them. */
class IcsCalendarTests {

    private static final Instant STAMP = Instant.parse("2026-12-13T09:30:00Z");
    private static final Instant START = Instant.parse("2026-12-20T18:00:00Z");
    private static final Instant END = Instant.parse("2026-12-20T21:00:00Z");

    private static IcsCalendar.Event event(String summary, String description, boolean cancelled) {
        return new IcsCalendar.Event("abc@remoterpg", STAMP, START, END, 2, summary, description,
                "https://rpg.example.com", cancelled);
    }

    /** The file's lines, unfolded as a calendar reads them. */
    private static List<String> unfolded(String file) {
        return Arrays.asList(file.replace("\r\n ", "").split("\r\n"));
    }

    @Nested
    class Lines {

        @Test
        void everyLineEndsWithCarriageReturnAndLineFeed() {
            String file = IcsCalendar.single(event("Keep", null, false));

            assertThat(file).endsWith("END:VCALENDAR\r\n");
            assertThat(file.replace("\r\n", "")).doesNotContain("\n").doesNotContain("\r");
        }

        @Test
        void aLongLineIsFoldedAtSeventyFiveBytes_neverInsideACharacter() {
            StringBuilder out = new StringBuilder();
            String content = "DESCRIPTION:" + "å".repeat(60);

            IcsCalendar.line(out, content);

            String[] lines = out.toString().split("\r\n");
            assertThat(lines).hasSizeGreaterThan(1);
            assertThat(lines).allSatisfy(line ->
                    assertThat(line.getBytes(StandardCharsets.UTF_8).length).isLessThanOrEqualTo(75));
            assertThat(Arrays.stream(lines).skip(1)).allSatisfy(line -> assertThat(line).startsWith(" "));
            assertThat(out.toString().replace("\r\n ", "").strip()).isEqualTo(content);
        }

        @Test
        void aShortLineStaysWhole() {
            StringBuilder out = new StringBuilder();

            IcsCalendar.line(out, "SUMMARY:Keep");

            assertThat(out).hasToString("SUMMARY:Keep\r\n");
        }

        @Test
        void textEscapesWhatTheFormatGivesAMeaning() {
            assertThat(IcsCalendar.text("a\\b;c,d\ne\r\nf")).isEqualTo("a\\\\b\\;c\\,d\\ne\\nf");
        }
    }

    @Nested
    class Events {

        @Test
        void anEventHasItsIdTimesInUtcSequenceAndText() {
            List<String> lines = unfolded(IcsCalendar.single(event("The Keep", "Chapter 3, the crypt", false)));

            assertThat(lines).containsSubsequence("BEGIN:VCALENDAR", "VERSION:2.0", "METHOD:PUBLISH", "BEGIN:VEVENT",
                    "UID:abc@remoterpg", "DTSTAMP:20261213T093000Z", "LAST-MODIFIED:20261213T093000Z",
                    "DTSTART:20261220T180000Z", "DTEND:20261220T210000Z", "SEQUENCE:2", "STATUS:CONFIRMED",
                    "SUMMARY:The Keep", "DESCRIPTION:Chapter 3\\, the crypt", "URL:https://rpg.example.com",
                    "END:VEVENT", "END:VCALENDAR");
        }

        @Test
        void aCancelledEventSaysSoInItsTitleToo() {
            List<String> lines = unfolded(IcsCalendar.single(event("The Keep", null, true)));

            assertThat(lines).contains("STATUS:CANCELLED", "SUMMARY:Cancelled: The Keep");
            assertThat(lines).noneMatch(line -> line.startsWith("DESCRIPTION"));
        }

        @Test
        void anEventWithoutTheGamesAddressHasNoUrl() {
            IcsCalendar.Event event = new IcsCalendar.Event("abc@remoterpg", STAMP, START, END, 0, "Keep", "  ", null,
                    false);

            List<String> lines = unfolded(IcsCalendar.single(event));

            assertThat(lines).noneMatch(line -> line.startsWith("URL") || line.startsWith("DESCRIPTION"));
        }
    }

    @Nested
    class Feeds {

        @Test
        void aFeedIsNamedAndAsksToBeFetchedEveryHour() {
            List<String> lines = unfolded(IcsCalendar.feed("Keep; and more", List.of(event("Keep", null, false))));

            assertThat(lines).contains("X-WR-CALNAME:Keep\\; and more", "NAME:Keep\\; and more",
                    "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H", "UID:abc@remoterpg");
        }

        @Test
        void anEmptyFeedIsStillACalendar() {
            List<String> lines = unfolded(IcsCalendar.feed("RemoteRPG", List.of()));

            assertThat(lines).startsWith("BEGIN:VCALENDAR").endsWith("END:VCALENDAR");
            assertThat(lines).doesNotContain("BEGIN:VEVENT");
        }
    }
}
