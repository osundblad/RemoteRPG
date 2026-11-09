package se.eris.rrpg.remoterpg.service;

import org.springframework.data.domain.Limit;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GeneratorProject;
import se.eris.rrpg.remoterpg.domain.GeneratorTable;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectDto;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectsDto;
import se.eris.rrpg.remoterpg.dto.GeneratorRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorRollResultDto;
import se.eris.rrpg.remoterpg.dto.GeneratorTableDto;
import se.eris.rrpg.remoterpg.dto.GeneratorTableSummaryDto;
import se.eris.rrpg.remoterpg.dto.GeneratorUploadResult;
import se.eris.rrpg.remoterpg.generator.EntryJson;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.generator.TableValidator;
import se.eris.rrpg.remoterpg.generator.engine.BasicEvaluator;
import se.eris.rrpg.remoterpg.generator.engine.Evaluator;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.RollResult;
import se.eris.rrpg.remoterpg.generator.engine.Table;
import se.eris.rrpg.remoterpg.generator.engine.TableEvaluationContext;
import se.eris.rrpg.remoterpg.repository.GeneratorProjectRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorTableRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/**
 * The game masters' random table projects, apart from campaigns. {@code owner} is the caller's Google email (or the
 * local owner without the Google gate), null when they have none: they may then use public projects only. Every
 * operation needs a game master; changes need the project's owner, reading the owner or a public project.
 */
@Service
public class GeneratorService {

    public static final int MAX_ROLLS = 100;
    private static final int SEARCH_LIMIT = 50;
    private static final int MAX_FILE_BYTES = 5 * 1024 * 1024;

    private final GeneratorProjectRepository projects;
    private final GeneratorTableRepository tables;
    private final ParticipantRepository participants;
    private final JsonMapper json;
    private final Evaluator evaluator;

    public GeneratorService(GeneratorProjectRepository projects, GeneratorTableRepository tables,
                            ParticipantRepository participants, JsonMapper json) {
        this.projects = projects;
        this.tables = tables;
        this.participants = participants;
        this.json = json;
        this.evaluator = new BasicEvaluator();
    }

    // ---- projects

    @Transactional(readOnly = true)
    public GeneratorProjectsDto myProjects(ParticipantPrincipal actor, String owner) {
        Access.requireGm(actor);
        if (owner == null) {
            return new GeneratorProjectsDto(false, List.of());
        }
        return new GeneratorProjectsDto(true, projects.findByOwnerEmailOrderByNameAsc(owner).stream()
                .map(p -> toDto(p, owner))
                .toList());
    }

    @Transactional(readOnly = true)
    public List<GeneratorProjectDto> searchPublic(ParticipantPrincipal actor, String owner, String query) {
        Access.requireGm(actor);
        String q = query == null ? "" : query.strip();
        return projects.searchPublic(owner == null ? "" : owner, q, Limit.of(SEARCH_LIMIT)).stream()
                .map(p -> toDto(p, owner))
                .toList();
    }

    @Transactional(readOnly = true)
    public GeneratorProjectDto project(ParticipantPrincipal actor, String owner, UUID projectId) {
        return toDto(readable(actor, owner, projectId), owner);
    }

    @Transactional
    public GeneratorProjectDto create(ParticipantPrincipal actor, String owner, GeneratorProjectRequest request) {
        Access.requireGm(actor);
        if (owner == null) {
            throw Errors.forbidden("Sign in with Google to have table projects of your own");
        }
        String name = request.name().strip();
        if (projects.existsByOwnerEmailAndNameIgnoreCase(owner, name)) {
            throw Errors.badRequest("You already have a project called " + name);
        }
        GeneratorProject project = new GeneratorProject(owner, displayName(actor), name);
        project.setDescription(request.description() == null ? "" : request.description().strip());
        project.setPublicProject(request.isPublic());
        return toDto(projects.save(project), owner);
    }

    @Transactional
    public GeneratorProjectDto update(ParticipantPrincipal actor, String owner, UUID projectId,
                                      GeneratorProjectRequest request) {
        GeneratorProject project = owned(actor, owner, projectId);
        String name = request.name().strip();
        if (!name.equalsIgnoreCase(project.getName()) && projects.existsByOwnerEmailAndNameIgnoreCase(owner, name)) {
            throw Errors.badRequest("You already have a project called " + name);
        }
        project.setName(name);
        project.setDescription(request.description() == null ? "" : request.description().strip());
        project.setPublicProject(request.isPublic());
        touch(actor, project);
        return toDto(project, owner);
    }

    @Transactional
    public void delete(ParticipantPrincipal actor, String owner, UUID projectId) {
        projects.delete(owned(actor, owner, projectId));
    }

    // ---- tables

    @Transactional(readOnly = true)
    public List<GeneratorTableSummaryDto> tables(ParticipantPrincipal actor, String owner, UUID projectId) {
        readable(actor, owner, projectId);
        return tables.findByProjectIdOrderByNameAsc(projectId).stream()
                .map(t -> new GeneratorTableSummaryDto(t.getName(), t.getUpdatedAt()))
                .toList();
    }

    @Transactional(readOnly = true)
    public GeneratorTableDto table(ParticipantPrincipal actor, String owner, UUID projectId, String name) {
        readable(actor, owner, projectId);
        GeneratorTable table = tables.findByProjectIdAndName(projectId, name)
                .orElseThrow(() -> Errors.notFound("No table called " + name));
        TableJson content = parse(table);
        return new GeneratorTableDto(table.getName(), content,
                TableValidator.validate(content, tableNames(projectId)).warnings(), table.getUpdatedAt());
    }

    /** A new table with one empty row. */
    @Transactional
    public GeneratorTableDto createTable(ParticipantPrincipal actor, String owner, UUID projectId, String name) {
        GeneratorProject project = owned(actor, owner, projectId);
        String trimmed = name.strip();
        TableJson content = new TableJson(trimmed,
                List.of(new EntryJson(1, "", null, null, null, null, null, null)), List.of());
        requireValid(content, tableNames(projectId));
        if (tables.findByProjectIdAndName(projectId, trimmed).isPresent()) {
            throw Errors.badRequest("There is already a table called " + trimmed);
        }
        GeneratorTable table = tables.save(new GeneratorTable(projectId, trimmed, write(content)));
        touch(actor, project);
        return new GeneratorTableDto(table.getName(), content, List.of(), table.getUpdatedAt());
    }

    /** Saves the table under {@code name}; a different name in the content renames it. */
    @Transactional
    public GeneratorTableDto saveTable(ParticipantPrincipal actor, String owner, UUID projectId, String name,
                                       TableJson content) {
        GeneratorProject project = owned(actor, owner, projectId);
        GeneratorTable table = tables.findByProjectIdAndName(projectId, name)
                .orElseThrow(() -> Errors.notFound("No table called " + name));
        if (content == null) {
            throw Errors.badRequest("No table");
        }
        String newName = content.name() == null ? name : content.name().strip();
        TableJson named = content.withName(newName);
        if (!newName.equals(name) && tables.findByProjectIdAndName(projectId, newName).isPresent()) {
            throw Errors.badRequest("There is already a table called " + newName);
        }
        Set<String> names = tableNames(projectId);
        names.remove(name);
        names.add(newName);
        List<String> warnings = requireValid(named, names);
        table.setName(newName);
        table.setContent(write(named));
        table.setUpdatedAt(Instant.now());
        touch(actor, project);
        return new GeneratorTableDto(newName, named, warnings, table.getUpdatedAt());
    }

    @Transactional
    public void deleteTable(ParticipantPrincipal actor, String owner, UUID projectId, String name) {
        GeneratorProject project = owned(actor, owner, projectId);
        GeneratorTable table = tables.findByProjectIdAndName(projectId, name)
                .orElseThrow(() -> Errors.notFound("No table called " + name));
        tables.delete(table);
        touch(actor, project);
    }

    /**
     * Adds the tables in the files: magic-item table files ({@code {"table": {...}}}), a bare table, or a ZIP of
     * such files. Tables that exist are replaced only with {@code replace}.
     */
    @Transactional
    public GeneratorUploadResult upload(ParticipantPrincipal actor, String owner, UUID projectId,
                                        Map<String, byte[]> files, boolean replace) {
        GeneratorProject project = owned(actor, owner, projectId);
        Map<String, TableJson> found = new LinkedHashMap<>();
        List<String> errors = new ArrayList<>();
        files.forEach((fileName, bytes) -> {
            if (fileName.toLowerCase().endsWith(".zip")) {
                unzip(fileName, bytes, found, errors);
            } else {
                readFile(fileName, bytes, found, errors);
            }
        });
        Set<String> names = tableNames(projectId);
        names.addAll(found.keySet());
        List<String> added = new ArrayList<>();
        List<String> replaced = new ArrayList<>();
        List<String> conflicts = new ArrayList<>();
        found.forEach((name, content) -> {
            TableValidator.Result result = TableValidator.validate(content, names);
            if (!result.errors().isEmpty()) {
                errors.add(name + ": " + String.join("; ", result.errors()));
                return;
            }
            GeneratorTable existing = tables.findByProjectIdAndName(projectId, name).orElse(null);
            if (existing == null) {
                tables.save(new GeneratorTable(projectId, name, write(content)));
                added.add(name);
            } else if (replace) {
                existing.setContent(write(content));
                existing.setUpdatedAt(Instant.now());
                replaced.add(name);
            } else {
                conflicts.add(name);
            }
        });
        if (!added.isEmpty() || !replaced.isEmpty()) {
            touch(actor, project);
        }
        return new GeneratorUploadResult(added, replaced, conflicts, errors);
    }

    /** Writes every table of the project as a magic-item table file in a ZIP. */
    @Transactional(readOnly = true)
    public void download(ParticipantPrincipal actor, String owner, UUID projectId, OutputStream out)
            throws IOException {
        readable(actor, owner, projectId);
        ZipOutputStream zip = new ZipOutputStream(out);
        for (GeneratorTable table : tables.findByProjectIdOrderByNameAsc(projectId)) {
            zip.putNextEntry(new ZipEntry(table.getName() + ".json"));
            zip.write(json.writerWithDefaultPrettyPrinter().writeValueAsBytes(new TableJson.File(parse(table))));
            zip.closeEntry();
        }
        zip.finish();
    }

    @Transactional(readOnly = true)
    public String projectName(ParticipantPrincipal actor, String owner, UUID projectId) {
        return readable(actor, owner, projectId).getName();
    }

    // ---- rolling

    @Transactional(readOnly = true)
    public List<GeneratorRollResultDto> roll(ParticipantPrincipal actor, String owner, UUID projectId,
                                             GeneratorRollRequest request) {
        readable(actor, owner, projectId);
        int times = request.times() == null ? 1 : request.times();
        if (times < 1 || times > MAX_ROLLS) {
            throw Errors.badRequest("Roll 1 to %d times".formatted(MAX_ROLLS));
        }
        List<Table> models = new ArrayList<>();
        for (GeneratorTable table : tables.findByProjectIdOrderByNameAsc(projectId)) {
            try {
                models.add(parse(table).toModel());
            } catch (IllegalArgumentException e) {
                throw Errors.badRequest("Table %s: %s".formatted(table.getName(), e.getMessage()));
            }
        }
        if (models.stream().noneMatch(t -> t.getName().equals(request.table()))) {
            throw Errors.notFound("No table called " + request.table());
        }
        List<String> parameters = request.parameters() == null ? List.of() : request.parameters();
        List<GeneratorRollResultDto> results = new ArrayList<>(times);
        for (int i = 0; i < times; i++) {
            try {
                RollResult result = TableEvaluationContext
                        .fromTables(evaluator, Parameters.from(parameters), models)
                        .roll(request.table());
                results.add(new GeneratorRollResultDto(result.string(), result.attributes().attributes()));
            } catch (IllegalArgumentException | IllegalStateException e) {
                throw Errors.badRequest(e.getMessage());
            }
        }
        return results;
    }

    // ---- helpers

    private GeneratorProject readable(ParticipantPrincipal actor, String owner, UUID projectId) {
        Access.requireGm(actor);
        GeneratorProject project = projects.findById(projectId)
                .orElseThrow(() -> Errors.notFound("No such project"));
        if (!project.isPublicProject() && !project.getOwnerEmail().equals(owner)) {
            throw Errors.notFound("No such project");
        }
        return project;
    }

    private GeneratorProject owned(ParticipantPrincipal actor, String owner, UUID projectId) {
        GeneratorProject project = readable(actor, owner, projectId);
        if (!project.getOwnerEmail().equals(owner)) {
            throw Errors.forbidden("Only the project's owner can change it");
        }
        return project;
    }

    private void touch(ParticipantPrincipal actor, GeneratorProject project) {
        project.setOwnerName(displayName(actor));
        project.setUpdatedAt(Instant.now());
    }

    private String displayName(ParticipantPrincipal actor) {
        return participants.findById(actor.participantId()).map(Participant::getDisplayName).orElse("Game master");
    }

    private GeneratorProjectDto toDto(GeneratorProject project, String owner) {
        return new GeneratorProjectDto(project.getId(), project.getName(), project.getDescription(),
                project.isPublicProject(), project.getOwnerName(), project.getOwnerEmail().equals(owner),
                tables.countByProjectId(project.getId()), project.getUpdatedAt());
    }

    private Set<String> tableNames(UUID projectId) {
        return tables.findByProjectIdOrderByNameAsc(projectId).stream()
                .map(GeneratorTable::getName)
                .collect(Collectors.toCollection(HashSet::new));
    }

    private List<String> requireValid(TableJson content, Set<String> projectTables) {
        TableValidator.Result result = TableValidator.validate(content, projectTables);
        if (!result.errors().isEmpty()) {
            throw Errors.badRequest(String.join("\n", result.errors()));
        }
        return result.warnings();
    }

    private TableJson parse(GeneratorTable table) {
        return json.readValue(table.getContent(), TableJson.class).withName(table.getName());
    }

    private String write(TableJson content) {
        return json.writeValueAsString(content);
    }

    private void readFile(String fileName, byte[] bytes, Map<String, TableJson> found, List<String> errors) {
        try {
            JsonNode node = json.readTree(bytes);
            JsonNode tableNode = node.has("table") ? node.get("table") : node;
            if (!tableNode.isObject() || !tableNode.has("entries")) {
                errors.add(fileName + ": not a table file");
                return;
            }
            TableJson table = json.treeToValue(tableNode, TableJson.class);
            String name = table.name() == null || table.name().isBlank() ? baseName(fileName) : table.name().strip();
            if (found.containsKey(name)) {
                errors.add(fileName + ": another file also has table " + name);
                return;
            }
            found.put(name, table.withName(name));
        } catch (JacksonException e) {
            errors.add(fileName + ": not valid JSON");
        }
    }

    private void unzip(String fileName, byte[] bytes, Map<String, TableJson> found, List<String> errors) {
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(bytes))) {
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                String entryName = entry.getName();
                if (entry.isDirectory() || !entryName.toLowerCase().endsWith(".json")
                        || entryName.startsWith("__MACOSX/")) {
                    continue;
                }
                byte[] content = zip.readNBytes(MAX_FILE_BYTES + 1);
                if (content.length > MAX_FILE_BYTES) {
                    errors.add(entryName + ": larger than 5 MB");
                    continue;
                }
                readFile(entryName.substring(entryName.lastIndexOf('/') + 1), content, found, errors);
            }
        } catch (IOException e) {
            errors.add(fileName + ": not a ZIP file");
        }
    }

    private static String baseName(String fileName) {
        int dot = fileName.lastIndexOf('.');
        return dot > 0 ? fileName.substring(0, dot) : fileName;
    }
}
