package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.GeneratorProject;
import se.eris.rrpg.remoterpg.domain.GeneratorTable;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import se.eris.rrpg.remoterpg.repository.GeneratorTableRepository;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;

/** The tables of the projects rolled on lately, read and kept until a project changes (see {@link #models}). */
final class ParsedTables {

    private final GeneratorTableRepository tables;
    /** Reads a stored table. */
    private final Function<GeneratorTable, TableJson> read;

    ParsedTables(GeneratorTableRepository tables, Function<GeneratorTable, TableJson> read) {
        this.tables = tables;
        this.read = read;
    }

    /**
     * The project's tables, ready to roll on. Reading them is costly for a large project, so what was read is kept
     * until the project changes (every change to its tables marks it, see {@code GeneratorService.touch}), for the
     * {@value #PARSED_PROJECTS} projects rolled on last. The tables do not change once read, so rolls share them.
     */
    List<Table> models(GeneratorProject project) {
        Parsed kept;
        synchronized (parsed) {
            kept = parsed.get(project.getId());
        }
        if (kept != null && kept.updatedAt().equals(project.getUpdatedAt())) {
            return kept.models();
        }
        Read read = parse(project.getId());
        if (read.characters() <= MAX_PARSED_CHARS) {
            synchronized (parsed) {
                parsed.put(project.getId(), new Parsed(project.getUpdatedAt(), read.models()));
            }
        }
        return read.models();
    }

    /** The tables of a project as read when it was last changed at {@code updatedAt}. */
    private record Parsed(Instant updatedAt, List<Table> models) {
    }

    static final int PARSED_PROJECTS = 50;
    /**
     * The largest project kept read, by the characters of its tables: read tables take several times that in memory,
     * so larger ones are read again for each roll rather than kept.
     */
    static final long MAX_PARSED_CHARS = 2_000_000;
    private final Map<UUID, Parsed> parsed = new LinkedHashMap<>(16, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<UUID, Parsed> eldest) {
            return size() > PARSED_PROJECTS;
        }
    };

    /** A project's tables as read, and how many characters of stored tables that took. */
    private record Read(List<Table> models, long characters) {
    }

    /** Reads the project's tables. */
    private @NonNull Read parse(UUID projectId) {
        List<Table> models = new ArrayList<>();
        long characters = 0;
        for (GeneratorTable table : tables.findByProjectIdOrderByNameAsc(projectId)) {
            characters += table.getContent() == null ? 0 : table.getContent().length();
            if (table.getProblem() != null) {
                continue; // still to be fixed; rolling it says so
            }
            try {
                models.add(read.apply(table).toModel());
            } catch (IllegalArgumentException e) {
                throw Errors.badRequest("Table %s: %s".formatted(table.getName(), e.getMessage()));
            } catch (RuntimeException e) {
                // Saved before a check that now refuses it (a null in a list, say): the table is at fault, not the
                // server, and saving it again says what is wrong.
                throw Errors.badRequest("Table %s cannot be read; open it and save it to see what is wrong"
                        .formatted(table.getName()));
            }
        }
        return new Read(List.copyOf(models), characters);
    }
}
