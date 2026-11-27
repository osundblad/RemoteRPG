package se.eris.rrpg.remoterpg.service;

import org.springframework.data.domain.Limit;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GeneratorForm;
import se.eris.rrpg.remoterpg.domain.GeneratorProject;
import se.eris.rrpg.remoterpg.domain.GeneratorTable;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.dto.GeneratorFormDto;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorFormSummaryDto;
import se.eris.rrpg.remoterpg.dto.GeneratorMadeDto;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectDto;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectsDto;
import se.eris.rrpg.remoterpg.dto.GeneratorRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorRollResultDto;
import se.eris.rrpg.remoterpg.dto.GeneratorTableDto;
import se.eris.rrpg.remoterpg.dto.GeneratorTableSummaryDto;
import se.eris.rrpg.remoterpg.dto.GeneratorUploadResult;
import se.eris.rrpg.remoterpg.dto.GeneratorVariableDto;
import se.eris.rrpg.remoterpg.generator.EntryJson;
import se.eris.rrpg.remoterpg.generator.FormFiller;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.generator.TableValidator;
import se.eris.rrpg.remoterpg.generator.TableVariables;
import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.BasicEvaluator;
import se.eris.rrpg.remoterpg.generator.engine.Evaluator;
import se.eris.rrpg.remoterpg.generator.engine.FormsToRoll;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.RollResult;
import se.eris.rrpg.remoterpg.generator.engine.VariableNotInContextException;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import se.eris.rrpg.remoterpg.generator.engine.RollBudget;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEvaluation;
import se.eris.rrpg.remoterpg.repository.GeneratorFormRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorProjectRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorTableRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.web.server.ResponseStatusException;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * The game masters' random table projects, apart from campaigns. {@code owner} is the caller's signed-in user (or the
 * local owner without the sign-in gate; see GeneratorOwner), null when they have none: they may then use public
 * projects only. What a caller asks for needs a game master; changes need the project's owner, reading the owner or a
 * public project. The few methods without a caller (reading tables to roll on, a project deleted by the server) say
 * so.
 */
@Service
public class GeneratorService {

    private static final int MAX_ROLLS = 100;
    /** The most forms that the rows of the tables rolled by one request have filled in. */
    private static final int MAX_MADE = 100;
    private static final int SEARCH_LIMIT = 50;
    private static final int MAX_NAME_LENGTH = 100;

    private final GeneratorProjectRepository projects;
    private final GeneratorTableRepository tables;
    private final GeneratorFormRepository forms;
    private final ParticipantRepository participants;
    private final JsonMapper json;
    private final JsonMapper json5;
    private final Evaluator evaluator;
    private final GeneratorUploads uploads;
    private final ParsedTables parsed;

    public GeneratorService(GeneratorProjectRepository projects, GeneratorTableRepository tables,
                            GeneratorFormRepository forms, ParticipantRepository participants, JsonMapper json) {
        this.projects = projects;
        this.tables = tables;
        this.forms = forms;
        this.participants = participants;
        this.json = json;
        this.json5 = Json5.reader(json);
        this.evaluator = new BasicEvaluator();
        this.uploads = new GeneratorUploads(json, json5);
        this.parsed = new ParsedTables(tables, this::parse);
    }

    // ---- projects

    @Transactional(readOnly = true)
    public GeneratorProjectsDto myProjects(ParticipantPrincipal actor, String owner) {
        Authorization.requireGm(actor);
        if (owner == null) {
            return new GeneratorProjectsDto(false, List.of());
        }
        return new GeneratorProjectsDto(true, projects.findByOwnerOrderByNameAsc(owner).stream()
                .map(p -> toDto(p, owner))
                .toList());
    }

    @Transactional(readOnly = true)
    public List<GeneratorProjectDto> searchPublic(ParticipantPrincipal actor, String owner, String query) {
        Authorization.requireGm(actor);
        String q = LikePatterns.escape(query == null ? "" : query.strip());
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
        Authorization.requireGm(actor);
        if (owner == null) {
            throw Errors.forbidden("Sign in to have table projects of your own");
        }
        String name = request.name().strip();
        requireNoProject(owner, name);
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
        if (!name.equalsIgnoreCase(project.getName())) {
            requireNoProject(owner, name);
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
                .map(t -> new GeneratorTableSummaryDto(t.getName(), t.getUpdatedAt(), t.getProblem()))
                .toList();
    }

    @Transactional(readOnly = true)
    public GeneratorTableDto table(ParticipantPrincipal actor, String owner, UUID projectId, String name) {
        readable(actor, owner, projectId);
        GeneratorTable table = tables.findByProjectIdAndName(projectId, name)
                .orElseThrow(() -> Errors.notFound("No table called " + name));
        if (table.getProblem() != null) {
            return new GeneratorTableDto(table.getName(), null, List.of(), table.getUpdatedAt(), table.getContent(),
                    table.getProblem());
        }
        TableJson content = parse(table);
        return new GeneratorTableDto(table.getName(), content,
                TableValidator.validate(content, tableNames(projectId), formNames(projectId)).warnings(), table.getUpdatedAt());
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
        requireValid(projectId, content, tableNames(projectId));
        requireNoTable(projectId, trimmed);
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
        if (!newName.equals(name)) {
            requireNoTable(projectId, newName);
        }
        Set<String> names = tableNames(projectId);
        names.remove(name);
        names.add(newName);
        List<String> warnings = requireValid(projectId, named, names);
        table.setName(newName);
        table.setContent(write(named));
        table.setProblem(null);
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
        requireNoForm(projectId, name);
        GeneratorForm form = forms.save(new GeneratorForm(projectId, name, formContent(request.content())));
        touch(actor, project);
        return toDto(form);
    }

    /**
     * Saves the form called {@code name}; another name in the request renames it, also in the rows of the project's
     * tables that have it filled in.
     */
    @Transactional
    public GeneratorFormDto saveForm(ParticipantPrincipal actor, String owner, UUID projectId, String name,
                                     GeneratorFormRequest request) {
        GeneratorProject project = owned(actor, owner, projectId);
        GeneratorForm form = findForm(projectId, name);
        String newName = formName(request.name());
        if (!newName.equals(name)) {
            requireNoForm(projectId, newName);
            renameInTables(projectId, name, newName);
        }
        form.setName(newName);
        form.setContent(formContent(request.content()));
        form.setUpdatedAt(Instant.now());
        touch(actor, project);
        return toDto(form);
    }

    /** The form's new name in the rows that have it filled in; a table that cannot be read is left as it is. */
    private void renameInTables(UUID projectId, String from, String to) {
        for (GeneratorTable table : tables.findByProjectIdOrderByNameAsc(projectId)) {
            TableJson content = readTable(table);
            if (content != null && content.rollsForm(from)) {
                table.setContent(write(content.withFormRenamed(from, to)));
                table.setUpdatedAt(Instant.now());
            }
        }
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
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public List<String> rollForm(ParticipantPrincipal actor, String owner, UUID projectId, String name, GeneratorFormRollRequest request) {
        GeneratorProject project = readable(actor, owner, projectId);
        GeneratorForm form = findForm(projectId, name);
        int times = rollTimes(request == null ? null : request.times());
        List<Table> models = parsed.models(project);
        // every tag of every time the form is filled in draws on one budget, so a request has a bound however it is made
        RollBudget.Output output = new RollBudget.Output();
        List<String> results = new ArrayList<>(times);
        for (int i = 0; i < times; i++) {
            try {
                String filled = FormFiller.fill(form.getContent(), models, evaluator, output);
                output.spend(name, filled.length());
                results.add(filled);
            } catch (IllegalArgumentException | IllegalStateException e) {
                throw Errors.badRequest(e.getMessage());
            }
        }
        return results;
    }

    /** What a .json or .json5 file that is not clearly a table is, as the uploader says; SKIP leaves it out. */
    public enum FileKind { TABLE, FORM, SKIP }

    /** {@link #upload(ParticipantPrincipal, String, UUID, Map, boolean, Map)} with no file's kind given. */
    @Transactional
    public GeneratorUploadResult upload(ParticipantPrincipal actor, String owner, UUID projectId,
                                        Map<String, byte[]> files, boolean replace) {
        return upload(actor, owner, projectId, files, replace, Map.of());
    }

    /**
     * Adds the tables and forms in the files: magic-item table files ({@code {"table": {...}}}) in .json or .json5, a
     * bare table, form files (.yaml, .yml, .txt, .md), or a ZIP of such files, where everything in a {@code forms/}
     * folder is a form. Tables and forms that exist are replaced only with {@code replace}.
     * <p>
     * A .json or .json5 file is read as a table first. One that is not clearly a table (it does not parse but holds
     * {@code $[...]} or {@code ${...}} tags, or it parses but has no entries) may be a broken table or a form: unless
     * {@code kinds} says which (by file name, as reported), nothing is saved and the file is returned as undecided.
     * A table that cannot be used (it does not parse, has no entries, or breaks the format's rules) is still added,
     * as uploaded and with why, to be fixed in the Raw tab.
     */
    @Transactional
    public GeneratorUploadResult upload(ParticipantPrincipal actor, String owner, UUID projectId,
                                        Map<String, byte[]> files, boolean replace, Map<String, FileKind> kinds) {
        GeneratorProject project = owned(actor, owner, projectId);
        List<String> errors = new ArrayList<>();
        GeneratorUploads.Found found = uploads.read(files, kinds, errors);
        if (!found.undecided.isEmpty()) {
            return new GeneratorUploadResult(List.of(), List.of(), List.of(), errors, found.undecided, List.of());
        }
        Set<String> names = tableNames(projectId);
        names.addAll(found.tables.keySet());
        names.addAll(found.toFix.keySet());
        Set<String> formNames = formNames(projectId);
        formNames.addAll(found.forms.keySet());
        List<String> added = new ArrayList<>();
        List<String> replaced = new ArrayList<>();
        List<String> conflicts = new ArrayList<>();
        List<String> toFix = new ArrayList<>();
        found.tables.forEach((name, content) -> {
            TableValidator.Result result = TableValidator.validate(content, names, formNames);
            if (!result.errors().isEmpty()) {
                // Kept as it was uploaded, so it can be fixed in the Raw tab, when it is not too large to keep.
                String text = json.writerWithDefaultPrettyPrinter().writeValueAsString(content);
                String problem = String.join("; ", result.errors());
                if (GeneratorUploads.keepsToFix(text)) {
                    found.toFix.put(name, new GeneratorUploads.ToFix(text, problem));
                } else {
                    errors.add(name + ": " + problem + "; too large to keep");
                }
                return;
            }
            saveUploadedTable(projectId, name, write(content), null, replace, added, replaced, conflicts);
        });
        found.toFix.forEach((name, broken) -> {
            if (saveUploadedTable(projectId, name, broken.text(), broken.problem(), replace, added, replaced,
                    conflicts)) {
                toFix.add(name + ": " + broken.problem());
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
        return new GeneratorUploadResult(added, replaced, conflicts, errors, List.of(), toFix);
    }

    /**
     * Adds an uploaded table, or replaces the one of the same name with {@code replace}; otherwise it is a conflict.
     * Returns whether it was saved.
     */
    private boolean saveUploadedTable(UUID projectId, String name, String content, String problem, boolean replace,
                                      List<String> added, List<String> replaced, List<String> conflicts) {
        GeneratorTable existing = tables.findByProjectIdAndName(projectId, name).orElse(null);
        if (existing == null) {
            GeneratorTable table = new GeneratorTable(projectId, name, content);
            table.setProblem(problem);
            tables.save(table);
            added.add(name);
            return true;
        }
        if (replace) {
            existing.setContent(content);
            existing.setProblem(problem);
            existing.setUpdatedAt(Instant.now());
            replaced.add(name);
            return true;
        }
        conflicts.add(name);
        return false;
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
            if (table.getProblem() != null) {
                // as it was uploaded, to be fixed; JSON5 reads any of it that is JSON as well
                zip.putNextEntry(new ZipEntry(table.getName() + ".json5"));
                zip.write(table.getContent().getBytes(StandardCharsets.UTF_8));
            } else {
                zip.putNextEntry(new ZipEntry(table.getName() + ".json"));
                zip.write(json.writerWithDefaultPrettyPrinter().writeValueAsBytes(new TableJson.File(parse(table))));
            }
            zip.closeEntry();
        }
        for (GeneratorForm form : forms.findByProjectIdOrderByNameAsc(projectId)) {
            zip.putNextEntry(new ZipEntry(GeneratorUploads.FORMS_FOLDER + entryName(form.getName())));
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

    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public List<GeneratorRollResultDto> roll(ParticipantPrincipal actor, String owner, UUID projectId,
                                             GeneratorRollRequest request) {
        GeneratorProject project = readable(actor, owner, projectId);
        int times = rollTimes(request.times());
        tables.findByProjectIdAndName(projectId, request.table())
                .filter(table -> table.getProblem() != null)
                .ifPresent(table -> {
                    throw Errors.badRequest("Table %s needs fixing in the Raw tab first: %s"
                            .formatted(table.getName(), table.getProblem()));
                });
        List<Table> models = parsed.models(project);
        if (models.stream().noneMatch(t -> t.getName().equals(request.table()))) {
            throw Errors.notFound("No table called " + request.table());
        }
        List<String> parameters = request.parameters() == null ? List.of() : request.parameters();
        RollBudget.Output output = new RollBudget.Output(); // shared by all the times, see RollBudget
        // the variables are evaluated once and every roll gets the same values; what a roll sets stays in its own scope
        VariableContext variables = VariableContext.newInstance();
        try {
            FormFiller.assignVariables(request.variables(), variables, output.timed(evaluator)::evalExpression);
        } catch (IllegalArgumentException | IllegalStateException e) {
            throw new RollVariablesException(e.getMessage());
        }
        List<GeneratorRollResultDto> results = new ArrayList<>(times);
        Map<String, String> formTexts = new HashMap<>();
        int made = 0;
        for (int i = 0; i < times; i++) {
            try {
                FormsToRoll toRoll = FormsToRoll.upTo(MAX_MADE);
                RollResult result = TableEvaluation
                        .fromTables(RollContext.of(evaluator, Parameters.from(parameters), variables.child(), output,
                                toRoll), models)
                        .roll(request.table());
                made += toRoll.forms().stream().mapToInt(FormsToRoll.FormToRoll::count).sum();
                if (made > MAX_MADE) {
                    throw new IllegalStateException("The rolls fill in more than %d forms; roll fewer times"
                            .formatted(MAX_MADE));
                }
                results.add(new GeneratorRollResultDto(result.string(), result.attributes().attributes(),
                        fillIn(projectId, toRoll.forms(), formTexts, models, output)));
            } catch (VariableNotInContextException e) {
                throw new RollVariablesException("%s. Enter it under Variables, e.g. %s".formatted(e.getMessage(),
                        example(projectId, request.table(), e.getVariable())));
            } catch (IllegalArgumentException | IllegalStateException e) {
                throw Errors.badRequest(e.getMessage());
            }
        }
        return results;
    }

    /**
     * The forms that a roll's rows have filled in, each time with rolls of its own.
     *
     * @param formTexts the forms read already in this request, by name
     */
    private List<GeneratorMadeDto> fillIn(UUID projectId, List<FormsToRoll.FormToRoll> toRoll,
                                          Map<String, String> formTexts, List<Table> models, RollBudget.Output output) {
        List<GeneratorMadeDto> made = new ArrayList<>();
        for (FormsToRoll.FormToRoll roll : toRoll) {
            String text = formTexts.computeIfAbsent(roll.form(), name -> forms.findByProjectIdAndName(projectId, name)
                    .map(GeneratorForm::getContent)
                    .orElseThrow(() -> new IllegalArgumentException(
                            "Table %s rolls the form %s, which the project does not have".formatted(roll.table(), name))));
            for (int i = 0; i < roll.count(); i++) {
                String filled = FormFiller.fill(text, models, evaluator, output);
                output.spend(roll.form(), filled.length());
                made.add(new GeneratorMadeDto(roll.form(), filled));
            }
        }
        return made;
    }

    /**
     * The variables the table and those it rolls read, as it is saved: what may be given when rolling it. None for a
     * table still to be fixed, which cannot be rolled.
     */
    @Transactional(readOnly = true)
    public List<GeneratorVariableDto> tableVariables(ParticipantPrincipal actor, String owner, UUID projectId,
                                                     String name) {
        readable(actor, owner, projectId);
        if (!tables.existsByProjectIdAndName(projectId, name)) {
            throw Errors.notFound("No table called " + name);
        }
        return variablesOf(projectId, name).stream()
                .map(v -> new GeneratorVariableDto(v.name(), v.required(), v.text()))
                .toList();
    }

    private List<TableVariables.Variable> variablesOf(UUID projectId, String table) {
        return TableVariables.of(table, name -> tables.findByProjectIdAndName(projectId, name)
                .map(this::readTable)
                .orElse(null));
    }

    /** How a value is given to a variable the table reads: a text in quotes, or a number. */
    private String example(UUID projectId, String table, String variable) {
        boolean text = variablesOf(projectId, table).stream().anyMatch(v -> v.name().equals(variable) && v.text());
        return variable + (text ? "='...'" : "=10");
    }

    /** The table's content, or null when it cannot be read: to be fixed, or saved before it was checked. */
    private TableJson readTable(GeneratorTable table) {
        if (table.getProblem() != null) {
            return null;
        }
        try {
            return parse(table);
        } catch (RuntimeException e) {
            return null;
        }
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
                .map(p -> p.isPublicProject() || p.getOwner().equals(owner))
                .orElse(false);
    }

    /** The names of the project's tables (none when it is gone). */
    @Transactional(readOnly = true)
    public Set<String> tableNamesOf(UUID projectId) {
        return tableNames(projectId);
    }

    /**
     * The project's tables to roll on, whoever asks: a campaign was linked to it by a GM who could read it.
     *
     * @throws IllegalArgumentException when the project is gone or a table cannot be read
     */
    @Transactional(readOnly = true, noRollbackFor = IllegalArgumentException.class)
    public List<Table> tablesOf(UUID projectId) {
        GeneratorProject project = projects.findById(projectId)
                .orElseThrow(() -> new IllegalArgumentException("The tables project is gone"));
        try {
            return parsed.models(project);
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

    // ---- helpers

    private GeneratorProject readable(ParticipantPrincipal actor, String owner, UUID projectId) {
        Authorization.requireGm(actor);
        GeneratorProject project = projects.findById(projectId)
                .orElseThrow(() -> Errors.notFound("No such project"));
        if (!project.isPublicProject() && !project.getOwner().equals(owner)) {
            throw Errors.notFound("No such project");
        }
        return project;
    }

    /**
     * Refuses an upload before its files are read: the project must be the actor's, and each file within what an
     * upload may hold (a ZIP up to as many bytes as it may unpack to, see {@link GeneratorUploads#ZIP_LIMITS}, anything
     * else up to {@value GeneratorUploads#MAX_FILE_BYTES}), so nobody makes the server read large files it would refuse
     * anyway.
     */
    @Transactional(readOnly = true)
    public void requireUpload(ParticipantPrincipal actor, String owner, UUID projectId,
                              Map<String, Long> fileSizes) {
        owned(actor, owner, projectId);
        fileSizes.forEach((fileName, size) -> {
            long max = fileName.toLowerCase(Locale.ROOT).endsWith(".zip") ? GeneratorUploads.ZIP_LIMITS.totalBytes()
                    : GeneratorUploads.MAX_FILE_BYTES;
            if (size > max) {
                throw Errors.badRequest("%s: a file may be at most %d MB".formatted(fileName, max / (1024 * 1024)));
            }
        });
    }

    private GeneratorProject owned(ParticipantPrincipal actor, String owner, UUID projectId) {
        GeneratorProject project = readable(actor, owner, projectId);
        if (!project.getOwner().equals(owner)) {
            throw Errors.forbidden("Only the project's owner can change it");
        }
        return project;
    }

    /** Refuses a project name the owner has already (in any case). */
    private void requireNoProject(String owner, String name) {
        if (projects.existsByOwnerAndNameIgnoreCase(owner, name)) {
            throw Errors.badRequest("You already have a project called " + name);
        }
    }

    /** Refuses a table name the project has already. */
    private void requireNoTable(UUID projectId, String name) {
        if (tables.existsByProjectIdAndName(projectId, name)) {
            throw Errors.badRequest("There is already a table called " + name);
        }
    }

    /** Refuses a form name the project has already. */
    private void requireNoForm(UUID projectId, String name) {
        if (forms.existsByProjectIdAndName(projectId, name)) {
            throw Errors.badRequest("There is already a form called " + name);
        }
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
                project.isPublicProject(), project.getOwnerName(), project.getOwner().equals(owner),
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
    static String formName(String requested) {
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

    /**
     * A form's name as a file name in the project's download: inside its folder whatever the name, so unzipping it
     * never writes elsewhere. Names are checked when forms are made; this guards those kept from before.
     */
    static String entryName(String formName) {
        String name = formName.replaceAll("[/\\\\]", "_").replaceAll("^\\.+", "");
        return name.isEmpty() ? "form.txt" : name;
    }

    private static String formContent(String content) {
        String text = content == null ? "" : content;
        if (text.length() > GeneratorUploads.MAX_FORM_CHARS) {
            throw Errors.badRequest("A form has at most %d characters".formatted(GeneratorUploads.MAX_FORM_CHARS));
        }
        return text;
    }

    static String extension(String fileName) {
        int dot = fileName.lastIndexOf('.');
        return dot > 0 && dot < fileName.length() - 1 ? fileName.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
    }

    /** The names of the project's tables, to change as the caller likes. */
    private Set<String> tableNames(UUID projectId) {
        return new HashSet<>(tables.findNamesByProjectId(projectId));
    }

    /** The names of the project's forms, to change as the caller likes. */
    private Set<String> formNames(UUID projectId) {
        return new HashSet<>(forms.findNamesByProjectId(projectId));
    }

    private List<String> requireValid(UUID projectId, TableJson content, Set<String> projectTables) {
        TableValidator.Result result = TableValidator.validate(content, projectTables, formNames(projectId));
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
}
