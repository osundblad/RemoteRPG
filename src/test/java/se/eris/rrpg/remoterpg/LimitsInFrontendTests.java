package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.service.Limit;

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

    @Test
    void theFrontendHasTheServersLimits() throws IOException {
        String builtIn = BUILT_IN.matcher(Files.readString(LIMITS)).results().map(found -> found.group(1))
                .collect(Collectors.joining());

        Map<String, Long> inFrontend = LINE.matcher(builtIn).results().collect(Collectors.toMap(
                (MatchResult line) -> line.group(1), line -> Long.valueOf(line.group(2).replace("_", ""))));

        assertThat(new TreeMap<>(inFrontend)).isEqualTo(Arrays.stream(Limit.values())
                .collect(Collectors.toMap(Limit::key, Limit::byDefault, (a, _) -> a, TreeMap::new)));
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
}
