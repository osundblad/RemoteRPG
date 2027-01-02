package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The links of the setup instructions ({@code README.md} and the pages of {@code docs/}) lead somewhere: to a file of
 * the repository, and to a heading of it where they name one.
 */
class DocLinksTests {

    private static final Path README = Path.of("README.md");
    private static final Path DOCS = Path.of("docs");

    /** A link's target: what stands in the parentheses of {@code [text](target)}. */
    private static final Pattern LINK = Pattern.compile("]\\(([^)\\s]+)\\)");

    /** An address with a scheme, such as {@code https:} or {@code mailto:}, which is not looked up. */
    private static final Pattern ELSEWHERE = Pattern.compile("[a-z]+:.*");

    private static final Pattern HEADING = Pattern.compile("#{1,6} +(.+)");

    @Test
    void everyLinkLeadsToAFileAndAHeadingThatAreThere() throws IOException {
        List<String> broken = new ArrayList<>();
        int checked = 0;
        for (Path page : pages()) {
            Matcher link = LINK.matcher(String.join("\n", prose(page)));
            while (link.find()) {
                String target = link.group(1);
                if (!ELSEWHERE.matcher(target).matches()) {
                    checked++;
                    if (!leadsSomewhere(page, target)) {
                        broken.add(page + ": " + target);
                    }
                }
            }
        }

        assertThat(checked).as("links looked up").isPositive();
        assertThat(broken).isEmpty();
    }

    @Test
    void theReadmeLinksToEveryPage() throws IOException {
        String readme = Files.readString(README);

        assertThat(pages()).filteredOn(page -> !page.equals(README)).isNotEmpty()
                .allSatisfy(page -> assertThat(readme).contains("](docs/" + page.getFileName() + ")"));
    }

    private static List<Path> pages() throws IOException {
        try (Stream<Path> docs = Files.list(DOCS)) {
            return Stream.concat(Stream.of(README), docs.filter(file -> file.toString().endsWith(".md")).sorted())
                    .toList();
        }
    }

    private static boolean leadsSomewhere(Path page, String target) throws IOException {
        String[] parts = target.split("#", 2);
        Path file = parts[0].isEmpty() ? page : page.resolveSibling(parts[0]).normalize();
        return Files.exists(file) && (parts.length == 1 || anchors(file).contains(parts[1]));
    }

    /** The anchors GitHub gives a page's headings: in lower case, without punctuation, a hyphen for each space. */
    private static Set<String> anchors(Path file) throws IOException {
        Set<String> anchors = new HashSet<>();
        for (String line : prose(file)) {
            Matcher heading = HEADING.matcher(line);
            if (heading.matches()) {
                anchors.add(heading.group(1).strip().toLowerCase(Locale.ROOT)
                        .replaceAll("[^\\p{L}\\p{N}\\p{M} _-]", "").replace(' ', '-'));
            }
        }
        return anchors;
    }

    /** A page's lines outside its code blocks, in which a comment of a script looks like a heading. */
    private static List<String> prose(Path file) throws IOException {
        List<String> prose = new ArrayList<>();
        boolean code = false;
        for (String line : Files.readAllLines(file)) {
            if (line.strip().startsWith("```")) {
                code = !code;
            } else if (!code) {
                prose.add(line);
            }
        }
        return prose;
    }
}
