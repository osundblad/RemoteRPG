package se.eris.rrpg.remoterpg.service;

import org.springframework.data.domain.Limit;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GeneratorForm;
import se.eris.rrpg.remoterpg.domain.GeneratorProject;
import se.eris.rrpg.remoterpg.domain.GeneratorTable;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.dto.GeneratorFormDto;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorFormSummaryDto;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectDto;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectsDto;
import se.eris.rrpg.remoterpg.dto.GeneratorRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorRollResultDto;
import se.eris.rrpg.remoterpg.dto.GeneratorTableDto;
import se.eris.rrpg.remoterpg.dto.GeneratorTableSummaryDto;
import se.eris.rrpg.remoterpg.dto.GeneratorUploadResult;
import se.eris.rrpg.remoterpg.generator.EntryJson;
import se.eris.rrpg.remoterpg.generator.FormFiller;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.generator.TableValidator;
import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.BasicEvaluator;
import se.eris.rrpg.remoterpg.generator.engine.Evaluator;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.RollResult;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEvaluation;
import se.eris.rrpg.remoterpg.repository.GeneratorFormRepository;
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
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.web.server.ResponseStatusException;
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
    private static final int MAX_FORM_CHARS = 200_000;
    private static final int MAX_NAME_LENGTH = 100;
    private static final String FORMS_FOLDER = "forms/";
    private static final Set<String> FORM_EXTENSIONS = Set.of("yaml", "yml", "txt", "md");

    private final GeneratorProjectRepository projects;
    private final GeneratorTableRepository tables;
    private final GeneratorFormRepository forms;
    private final ParticipantRepository participants;
    private final JsonMapper json;
    private final JsonMapper json5;
    private final Evaluator evaluator;

    public GeneratorService(GeneratorProjectRepository projects, GeneratorTableRepository tables,
                            GeneratorFormRepository forms, ParticipantRepository participants, JsonMapper json) {
        this.projects = projects;
        this.tables = tables;
        this.forms = forms;
        this.participants = participants;
        this.json = json;
        this.json5 = Json5.reader(json);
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

    /** Deletes a project with its tables and forms, without asking who wants it: for the server's own housekeeping. */
    @Transactional
    public void deleteProject(UUID projectId) {
        projects.deleteById(projectId);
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

    /**
     * A new table with one empty row.
     */
    @Transactional
    public GeneratorTableDto createTable(ParticipantPrincipal actor, String owner, UUID projectId, String name) {
        GeneratorProject project = owned(actor, owner, projectId);
        String trimmed = TableJson.tableName(name);
        TableJson content = new TableJson(trimmed,
                List.of(new EntryJson(1, null, "", null, null, null, null, null, null)), List.of());
        requireValid(content, tableNames(projectId));
        if (tables.findByProjectIdAndName(projectId, trimmed).isPresent()) {
            throw Errors.badRequest("There is already a table called " + trimmed);
        }
        GeneratorTable table = tables.save(new GeneratorTable(projectId, trimmed, write(content)));
        touch(actor, project);
        return new GeneratorTableDto(table.getName(), content, List.of(), table.getUpdatedAt());
    }

    /**
     * Saves the table under {@code name}; a different name in the content renames it.
     */
    @Transactional
    public GeneratorTableDto saveTable(ParticipantPrincipal actor, String owner, UUID projectId, String name,
                                       TableJson content) {
        GeneratorProject project = owned(actor, owner, projectId);
        GeneratorTable table = tables.findByProjectIdAndName(projectId, name)
                .orElseThrow(() -> Errors.notFound("No table called " + name));
        if (content == null) {
            throw Errors.badRequest("No table");
        }
        String newName = content.name() == null ? name : TableJson.tableName(content.name());
        TableJson named = content.withTableNames().withName(newName);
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

    // ---- forms

    @Transactional(readOnly = true)
    public List<GeneratorFormSummaryDto> forms(ParticipantPrincipal actor, String owner, UUID projectId) {
        readable(actor, owner, projectId);
        return forms.findByProjectIdOrderByNameAsc(projectId).stream()
                .map(f -> new GeneratorFormSummaryDto(f.getName(), f.getUpdatedAt()))
                .toList();
    }

    @Transactional(readOnly = true)
    public GeneratorFormDto form(ParticipantPrincipal actor, String owner, UUID projectId, String name) {
        readable(actor, owner, projectId);
        return toDto(findForm(projectId, name));
    }

    @Transactional
    public GeneratorFormDto createForm(ParticipantPrincipal actor, String owner, UUID projectId,
                                       GeneratorFormRequest request) {
        GeneratorProject project = owned(actor, owner, projectId);
        String name = formName(request.name());
        if (forms.findByProjectIdAndName(projectId, name).isPresent()) {
            throw Errors.badRequest("There is already a form called " + name);
        }
        GeneratorForm form = forms.save(new GeneratorForm(projectId, name, formContent(request.content())));
        touch(actor, project);
        return toDto(form);
    }

    /**
     * Saves the form called {@code name}; another name in the request renames it.
     */
    @Transactional
    public GeneratorFormDto saveForm(ParticipantPrincipal actor, String owner, UUID projectId, String name,
                                     GeneratorFormRequest request) {
        GeneratorProject project = owned(actor, owner, projectId);
        GeneratorForm form = findForm(projectId, name);
        String newName = formName(request.name());
        if (!newName.equals(name) && forms.findByProjectIdAndName(projectId, newName).isPresent()) {
            throw Errors.badRequest("There is already a form called " + newName);
        }
        form.setName(newName);
        form.setContent(formContent(request.content()));
        form.setUpdatedAt(Instant.now());
        touch(actor, project);
        return toDto(form);
    }

    @Transactional
    public void deleteForm(ParticipantPrincipal actor, String owner, UUID projectId, String name) {
        GeneratorProject project = owned(actor, owner, projectId);
        forms.delete(findForm(projectId, name));
        touch(actor, project);
    }

    /**
     * The form filled in {@code times} times, each with rolls of its own.
     */
    @Transactional(readOnly = true)
    public List<String> rollForm(ParticipantPrincipal actor, String owner, UUID projectId, String name, GeneratorFormRollRequest request) {
        readable(actor, owner, projectId);
        GeneratorForm form = findForm(projectId, name);
        int times = rollTimes(request == null ? null : request.times());
        List<Table> models = models(projectId);
        List<String> results = new ArrayList<>(times);
        for (int i = 0; i < times; i++) {
            try {
                results.add(FormFiller.fill(form.getContent(),
                        (roll, variables) -> TableEvaluation.fromTables(
                                        RollContext.of(evaluator, Parameters.from(roll.parameters()), variables), models)
                                .roll(roll.table()),
                        (expression, context) -> evaluator.evalExpression(expression, context)));
            } catch (IllegalArgumentException | IllegalStateException e) {
                throw Errors.badRequest(e.getMessage());
            }
        }
        return results;
    }

    /**
     * Adds the tables and forms in the files: magic-item table files ({@code {"table": {...}}}) in .json or .json5, a
     * bare table, form files (.yaml, .yml, .txt, .md, or .json/.json5 that is not a table), or a ZIP of such files,
     * where everything in a {@code forms/} folder is a form. Tables and forms that exist are replaced only with {@code replace}.
     */
    @Transactional
    public GeneratorUploadResult upload(ParticipantPrincipal actor, String owner, UUID projectId,
                                        Map<String, byte[]> files, boolean replace) {
        GeneratorProject project = owned(actor, owner, projectId);
        Found found = new Found();
        List<String> errors = new ArrayList<>();
        files.forEach((fileName, bytes) -> {
            if (fileName.toLowerCase().endsWith(".zip")) {
                unzip(fileName, bytes, found, errors);
            } else if (!readFile(fileName, bytes, false, found, errors)) {
                errors.add(fileName + ": not a table or form file");
            }
        });
        Set<String> names = tableNames(projectId);
        names.addAll(found.tables.keySet());
        List<String> added = new ArrayList<>();
        List<String> replaced = new ArrayList<>();
        List<String> conflicts = new ArrayList<>();
        found.tables.forEach((name, content) -> {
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
        found.forms.forEach((name, content) -> {
            GeneratorForm existing = forms.findByProjectIdAndName(projectId, name).orElse(null);
            if (existing == null) {
                forms.save(new GeneratorForm(projectId, name, content));
                added.add(name);
            } else if (replace) {
                existing.setContent(content);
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

    /**
     * Writes every table of the project as a magic-item table file in a ZIP, and its forms in a forms folder.
     */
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
        for (GeneratorForm form : forms.findByProjectIdOrderByNameAsc(projectId)) {
            zip.putNextEntry(new ZipEntry(FORMS_FOLDER + form.getName()));
            zip.write(form.getContent().getBytes(StandardCharsets.UTF_8));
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
        int times = rollTimes(request.times());
        List<Table> models = models(projectId);
        if (models.stream().noneMatch(t -> t.getName().equals(request.table()))) {
            throw Errors.notFound("No table called " + request.table());
        }
        List<String> parameters = request.parameters() == null ? List.of() : request.parameters();
        // the variables are evaluated once and every roll gets the same values; what a roll sets stays in its own scope
        VariableContext variables = VariableContext.newInstance();
        try {
            FormFiller.assignVariables(request.variables(), variables,
                    (expression, context) -> evaluator.evalExpression(expression, context));
        } catch (IllegalArgumentException | IllegalStateException e) {
            throw Errors.badRequest(e.getMessage());
        }
        List<GeneratorRollResultDto> results = new ArrayList<>(times);
        for (int i = 0; i < times; i++) {
            try {
                RollResult result = TableEvaluation
                        .fromTables(RollContext.of(evaluator, Parameters.from(parameters), variables.child()), models)
                        .roll(request.table());
                results.add(new GeneratorRollResultDto(result.string(), result.attributes().attributes()));
            } catch (IllegalArgumentException | IllegalStateException e) {
                throw Errors.badRequest(e.getMessage());
            }
        }
        return results;
    }

    private static int rollTimes(Integer requested) {
        int times = requested == null ? 1 : requested;
        if (times < 1 || times > MAX_ROLLS) {
            throw Errors.badRequest("Roll 1 to %d times".formatted(MAX_ROLLS));
        }
        return times;
    }

    // ---- for campaigns: the tables their derived values roll on

    /** Whether {@code owner} may read the project: theirs, or public. */
    @Transactional(readOnly = true)
    public boolean readableBy(String owner, UUID projectId) {
        return projects.findById(projectId)
                .map(p -> p.isPublicProject() || p.getOwnerEmail().equals(owner))
                .orElse(false);
    }

    /** The names of the project's tables (none when it is gone). */
    @Transactional(readOnly = true)
    public Set<String> tableNamesOf(UUID projectId) {
        return tables.findByProjectIdOrderByNameAsc(projectId).stream()
                .map(GeneratorTable::getName)
                .collect(java.util.stream.Collectors.toSet());
    }

    /**
     * The project's tables to roll on, whoever asks: a campaign was linked to it by a GM who could read it.
     *
     * @throws IllegalArgumentException when the project is gone or a table cannot be read
     */
    @Transactional(readOnly = true, noRollbackFor = IllegalArgumentException.class)
    public List<Table> tablesOf(UUID projectId) {
        if (!projects.existsById(projectId)) {
            throw new IllegalArgumentException("The tables project is gone");
        }
        try {
            return models(projectId);
        } catch (ResponseStatusException e) {
            throw new IllegalArgumentException(e.getReason(), e);
        }
    }

    /**
     * The tables of the projects to roll on, as {@link #tablesOf(UUID)}: of tables with the same name, the one of the
     * project first in the list.
     *
     * @throws IllegalArgumentException when a project is gone or a table cannot be read
     */
    @Transactional(readOnly = true, noRollbackFor = IllegalArgumentException.class)
    public List<Table> tablesOf(List<UUID> projectIds) {
        Map<String, Table> byName = new LinkedHashMap<>();
        for (UUID projectId : projectIds) {
            for (Table table : tablesOf(projectId)) {
                byName.putIfAbsent(table.getName(), table);
            }
        }
        return List.copyOf(byName.values());
    }

    private List<Table> models(UUID projectId) {
        List<Table> models = new ArrayList<>();
        for (GeneratorTable table : tables.findByProjectIdOrderByNameAsc(projectId)) {
            try {
                models.add(parse(table).toModel());
            } catch (IllegalArgumentException e) {
                throw Errors.badRequest("Table %s: %s".formatted(table.getName(), e.getMessage()));
            }
        }
        return models;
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
                tables.countByProjectId(project.getId()), forms.countByProjectId(project.getId()),
                project.getUpdatedAt());
    }

    private GeneratorFormDto toDto(GeneratorForm form) {
        return new GeneratorFormDto(form.getName(), form.getContent(),
                FormFiller.validate(form.getContent(), tableNames(form.getProjectId())), form.getUpdatedAt());
    }

    private GeneratorForm findForm(UUID projectId, String name) {
        return forms.findByProjectIdAndName(projectId, name)
                .orElseThrow(() -> Errors.notFound("No form called " + name));
    }

    /**
     * The form name, with {@code .txt} when it has no extension; it is a file name, without folders.
     */
    private static String formName(String requested) {
        String name = requested == null ? "" : requested.strip();
        if (name.isEmpty() || name.startsWith(".") || name.contains("/") || name.contains("\\")) {
            throw Errors.badRequest("A form name is a file name such as orc.yaml");
        }
        if (extension(name).isEmpty()) {
            name = name + ".txt";
        }
        if (name.length() > MAX_NAME_LENGTH) {
            throw Errors.badRequest("A form name has at most %d characters".formatted(MAX_NAME_LENGTH));
        }
        return name;
    }

    private static String formContent(String content) {
        String text = content == null ? "" : content;
        if (text.length() > MAX_FORM_CHARS) {
            throw Errors.badRequest("A form has at most %d characters".formatted(MAX_FORM_CHARS));
        }
        return text;
    }

    private static String extension(String fileName) {
        int dot = fileName.lastIndexOf('.');
        return dot > 0 && dot < fileName.length() - 1 ? fileName.substring(dot + 1).toLowerCase() : "";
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

    /**
     * The tables and forms of an upload, by name.
     */
    private static final class Found {
        final Map<String, TableJson> tables = new LinkedHashMap<>();
        final Map<String, String> forms = new LinkedHashMap<>();
    }

    /**
     * Reads a table or form file into {@code found}; {@code form} reads it as a form whatever its extension.
     * Returns false for files that are neither.
     */
    private boolean readFile(String fileName, byte[] bytes, boolean form, Found found, List<String> errors) {
        String extension = extension(fileName);
        if (form || FORM_EXTENSIONS.contains(extension)) {
            addForm(fileName, bytes, found, errors);
            return true;
        }
        if (!Json5.EXTENSIONS.contains(extension)) {
            return false;
        }
        JsonNode node;
        try {
            node = json5.readTree(bytes);
        } catch (JacksonException e) {
            String text = text(bytes);
            if (text.contains("$[") || text.contains("${")) {
                addForm(fileName, bytes, found, errors);
            } else {
                errors.add(fileName + ": not valid " + (extension.equals("json5") ? "JSON5" : "JSON"));
            }
            return true;
        }
        JsonNode tableNode = node.has("table") ? node.get("table") : node;
        if (!tableNode.isObject() || !tableNode.has("entries")) {
            addForm(fileName, bytes, found, errors);
            return true;
        }
        try {
            TableJson table = json.treeToValue(tableNode, TableJson.class);
            String name = TableJson.tableName(
                    table.name() == null || table.name().isBlank() ? baseName(fileName) : table.name());
            if (found.tables.containsKey(name)) {
                errors.add(fileName + ": another file also has table " + name);
            } else {
                found.tables.put(name, table.withTableNames().withName(name));
            }
        } catch (JacksonException e) {
            errors.add(fileName + ": not a table file");
        }
        return true;
    }

    private static void addForm(String fileName, byte[] bytes, Found found, List<String> errors) {
        String text = text(bytes);
        if (text.length() > MAX_FORM_CHARS) {
            errors.add(fileName + ": a form has at most %d characters".formatted(MAX_FORM_CHARS));
            return;
        }
        String name = fileName.strip();
        if (name.isEmpty() || name.length() > MAX_NAME_LENGTH) {
            errors.add(fileName + ": a form name has 1 to %d characters".formatted(MAX_NAME_LENGTH));
        } else if (found.forms.containsKey(name)) {
            errors.add(fileName + ": another file is also called " + name);
        } else {
            found.forms.put(name, text);
        }
    }

    private static String text(byte[] bytes) {
        String text = new String(bytes, StandardCharsets.UTF_8);
        return text.startsWith("\uFEFF") ? text.substring(1) : text;
    }

    private void unzip(String fileName, byte[] bytes, Found found, List<String> errors) {
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(bytes))) {
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                String entryName = entry.getName();
                String file = entryName.substring(entryName.lastIndexOf('/') + 1);
                if (entry.isDirectory() || entryName.startsWith("__MACOSX/") || file.startsWith(".")) {
                    continue;
                }
                boolean form = ("/" + entryName).contains("/" + FORMS_FOLDER);
                if (!form && !FORM_EXTENSIONS.contains(extension(file)) && !Json5.EXTENSIONS.contains(extension(file))) {
                    continue;
                }
                byte[] content = zip.readNBytes(MAX_FILE_BYTES + 1);
                if (content.length > MAX_FILE_BYTES) {
                    errors.add(entryName + ": larger than 5 MB");
                    continue;
                }
                readFile(file, content, form, found, errors);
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
