package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.service.Limit;
import se.eris.rrpg.remoterpg.service.TrashTimes;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.MatchResult;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The limits built into the frontend, which its pages go by until the server has answered, are the server's: a limit
 * added, removed or changed on one side only fails here.
 */
class LimitsInFrontendTests {

    private static final Path LIMITS = Path.of("frontend", "src", "app", "core", "limits.ts");
    /** The object literal of the built-in limits. */
    private static final Pattern BUILT_IN = Pattern.compile("BUILT_IN_LIMITS = \\{(.*?)\\n}", Pattern.DOTALL);
    /** A line of it: {@code tokensPerMap: 500,}. */
    private static final Pattern LINE = Pattern.compile("(?m)^ {2}(\\w+): ([\\d_]+),$");

    /** The words for what is counted, and a line of them: {@code notesPerMap: ['This map', 'note', 'notes'],}. */
    private static final Pattern COUNTED = Pattern.compile("COUNTED = \\{(.*?)\\n}", Pattern.DOTALL);
    private static final Pattern WORDS = Pattern.compile("(?m)^ {2}(\\w+): \\['([^']+)', '([^']+)', '([^']+)'],$");

    private static final Path REFUSALS = Path.of("frontend", "src", "app", "pages", "limits", "limit-refusals.ts");
    /** One of its three lists of words, and a line of one: {@code labelLength: "A label's name",}. */
    private static final Pattern LIST = Pattern.compile("^const (\\w+): [^\n]*\\{\\n(.*?)^};",
            Pattern.DOTALL | Pattern.MULTILINE);
    private static final Pattern SAID = Pattern.compile("(?m)^ {2}(\\w+):\\s+(['\"])(.+)\\2,$");

    @Test
    void theFrontendHasTheServersLimits() throws IOException {
        String builtIn = BUILT_IN.matcher(Files.readString(LIMITS)).results().map(found -> found.group(1))
                .collect(Collectors.joining());

        Map<String, Long> inFrontend = LINE.matcher(builtIn).results().collect(Collectors.toMap(
                (MatchResult line) -> line.group(1), line -> Long.valueOf(line.group(2).replace("_", ""))));

        assertThat(new TreeMap<>(inFrontend)).isEqualTo(Arrays.stream(Limit.values())
                .collect(Collectors.toMap(Limit::key, Limit::byDefault, (a, _) -> a, TreeMap::new)));
    }

    @Test
    void theFrontendHasTheServersDaysInTheTrash() throws IOException {
        assertThat(Files.readString(LIMITS)).contains("BUILT_IN_TRASH_DAYS = {\n  campaignTrashDays: "
                + TrashTimes.CAMPAIGNS.toDays() + ",\n  libraryTrashDays: " + TrashTimes.LIBRARY.toDays() + ",\n}");
    }

    /** The two word a refusal alike: whose things a limit counts, and what one and several are called. */
    @Test
    void theFrontendSaysItInTheServersWords() throws IOException {
        String counted = COUNTED.matcher(Files.readString(LIMITS)).results().map(found -> found.group(1))
                .collect(Collectors.joining());

        Map<String, List<String>> inFrontend = WORDS.matcher(counted).results().collect(Collectors.toMap(
                (MatchResult line) -> line.group(1), line -> List.of(line.group(2), line.group(3), line.group(4))));

        assertThat(new TreeMap<>(inFrontend)).isEqualTo(Arrays.stream(Limit.values())
                .filter(limit -> !limit.words().isEmpty())
                .collect(Collectors.toMap(Limit::key, Limit::words, (a, _) -> a, TreeMap::new)));
    }

    /** The Limits page tells what people are told at a limit, in words the server's code has for that. */
    @Test
    void theLimitsPageQuotesTheServer() throws IOException {
        Map<String, Map<String, String>> lists = LIST.matcher(Files.readString(REFUSALS)).results()
                .collect(Collectors.toMap(list -> list.group(1), list -> SAID.matcher(list.group(2)).results()
                        .collect(Collectors.toMap((MatchResult line) -> line.group(1), line -> line.group(3)))));
        String server;
        try (Stream<Path> files = Files.walk(Path.of("src", "main", "java"))) {
            StringBuilder all = new StringBuilder();
            for (Path file : files.filter(f -> f.toString().endsWith(".java")).toList()) {
                all.append(Files.readString(file));
            }
            server = all.toString();
        }

        assertThat(lists).containsOnlyKeys("TEXTS", "ADVICE", "OTHERS");
        assertThat(lists.get("TEXTS")).hasSize(16).allSatisfy((key, words) -> assertThat(server)
                .containsPattern("\\b" + constant(key) + ", \"" + Pattern.quote(words) + "\""));
        assertThat(lists.get("ADVICE")).hasSize(5).allSatisfy((_, words) -> assertThat(server).contains(words + '"'));
        assertThat(lists.get("OTHERS")).hasSize(13).allSatisfy((_, words) -> assertThat(server)
                .contains('"' + words.substring(0, words.indexOf('{'))));
    }

    private static String constant(String key) {
        return Arrays.stream(Limit.values()).filter(limit -> limit.key().equals(key)).findFirst().orElseThrow().name();
    }
}
