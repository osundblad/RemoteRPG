package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.SampleSetDto;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;

/**
 * The sample tables and forms that come with the app: those of each system in the source's {@code systems/} folder
 * ({@code systems/<system>/tables}, and folders in it such as {@code tables/forms}), built into the jar under
 * {@code samples/} (see pom.xml). A file in a folder is added by its own name, as an upload of it would be. A game master starts an
 * empty table project from them; they are added as uploaded files are.
 */
@Component
public class SampleTables {

    private static final Logger LOG = LoggerFactory.getLogger(SampleTables.class);
    private static final String PATTERN = "classpath*:samples/*/tables/**";
    private static final String TABLES_FOLDER = "/tables/";

    /** The files of each system, by system and then file name, both in name order. */
    private final Map<String, Map<String, byte[]>> sets;

    public SampleTables() {
        this(PATTERN);
    }

    SampleTables(String pattern) {
        this.sets = load(pattern);
        LOG.info("Sample tables: {}", sets.isEmpty() ? "none found"
                : sets.entrySet().stream().map(e -> e.getKey() + " (" + e.getValue().size() + " files)").toList());
    }

    /** GM: the sample sets, with how many tables and forms each has. */
    public List<SampleSetDto> list(ParticipantPrincipal actor) {
        Authorization.requireGm(actor);
        List<SampleSetDto> list = new ArrayList<>();
        sets.forEach((name, files) -> {
            long forms = files.keySet().stream().filter(SampleTables::isForm).count();
            list.add(new SampleSetDto(name, files.size() - (int) forms, (int) forms));
        });
        return list;
    }

    /** The files of a sample set, by file name, to add as uploaded; 404 for a set there is none of. */
    public @NonNull Map<String, byte[]> files(String name) {
        Map<String, byte[]> files = sets.get(name);
        if (files == null) {
            throw Errors.notFound("No sample tables called " + name);
        }
        return new LinkedHashMap<>(files);
    }

    /** Forms are the text files; the rest (.json, .json5) are tables, as when uploading. */
    private static boolean isForm(String fileName) {
        String lower = fileName.toLowerCase(Locale.ROOT);
        return lower.endsWith(".yaml") || lower.endsWith(".yml") || lower.endsWith(".txt") || lower.endsWith(".md");
    }

    private static Map<String, Map<String, byte[]>> load(String pattern) {
        Map<String, Map<String, byte[]>> sets = new TreeMap<>();
        try {
            for (Resource resource : new PathMatchingResourcePatternResolver().getResources(pattern)) {
                if (!resource.isReadable() || resource.getFilename() == null) {
                    continue;
                }
                // ".../samples/Drakar%20&%20Demoner/tables/n%C3%A4rstridsvapen.json": the system is the folder above.
                String path = URLDecoder.decode(resource.getURL().toString().replace("+", "%2B"),
                        StandardCharsets.UTF_8);
                int tables = path.lastIndexOf(TABLES_FOLDER);
                String system = path.substring(path.lastIndexOf('/', tables - 1) + 1, tables);
                String inTables = path.substring(tables + TABLES_FOLDER.length());
                if (inTables.isEmpty() || inTables.endsWith("/")) {
                    continue; // a folder, as a jar lists them too
                }
                String fileName = inTables.substring(inTables.lastIndexOf('/') + 1);
                if (fileName.startsWith(".")) {
                    continue; // e.g. a .DS_Store
                }
                try (var in = resource.getInputStream()) {
                    sets.computeIfAbsent(system, _ -> new TreeMap<>()).put(fileName, in.readAllBytes());
                }
            }
        } catch (IOException e) {
            throw new UncheckedIOException("Could not read the sample tables", e);
        }
        return sets;
    }
}
