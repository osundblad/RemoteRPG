package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.data.domain.Limit;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GeneratorForm;
import se.eris.rrpg.remoterpg.domain.GeneratorProject;
import se.eris.rrpg.remoterpg.domain.GeneratorTable;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.dto.CampaignTablesProjectDto;
import se.eris.rrpg.remoterpg.dto.GeneratorFormDto;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorFormSummaryDto;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectDto;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectsDto;
import se.eris.rrpg.remoterpg.dto.GeneratorSearchTextsDto;
import se.eris.rrpg.remoterpg.dto.GeneratorTableDto;
import se.eris.rrpg.remoterpg.dto.GeneratorTableSummaryDto;
import se.eris.rrpg.remoterpg.dto.GeneratorUploadResult;
import se.eris.rrpg.remoterpg.generator.EntryJson;
import se.eris.rrpg.remoterpg.generator.FormFiller;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.generator.TableValidator;
import se.eris.rrpg.remoterpg.repository.GeneratorFormRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorProjectRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorTableRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.StoredJson;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Predicate;
import java.util.zip.ZipEntry;

import static se.eris.rrpg.remoterpg.service.Limit.PROJECT_DESCRIPTION_LENGTH;
import static se.eris.rrpg.remoterpg.service.Limit.TABLE_NAME_LENGTH;
import static se.eris.rrpg.remoterpg.service.Limit.TABLE_ROWS;
import java.util.zip.ZipOutputStream;

/**
 * The game masters' random table projects, apart from campaigns. {@code owner} is the caller's signed-in user (or the
 * local owner without the sign-in gate; see GeneratorOwner), null when they have none: they may then use public
 * projects only. What a caller asks for needs a game master; changes need the project's owner, reading the owner or a
 * public project. The one method without a caller (a project deleted by the server) says so. Rolling on the
 * projects' tables is {@link GeneratorRolls}'.
 */
@Service
public class GeneratorService {

    private static final int SEARCH_LIMIT = 50;
    /** The longest name of a project, a table or a form. */
    public static final int MAX_NAME_LENGTH = 100;
    /** The longest description of a project. */
    public static final int MAX_DESCRIPTION_LENGTH = 2_000;
    /** The most rows of a table, with those of its sub-tables. */
    static final int MAX_ROWS = 10_000;

    private final GeneratorProjectRepository projects;
    private final GeneratorTableRepository tables;
    private final GeneratorFormRepository forms;
    private final ParticipantRepository participants;
    private final JsonMapper json;
    private final JsonMapper json5;
    private final GeneratorUploads uploads;
    private final Users users;
    private final TableProjectChanges changes;
    /** What is taken now, on top of the most the code takes. */
    private final Limits limits;

    public GeneratorService(GeneratorProjectRepository projects, GeneratorTableRepository tables,
                            GeneratorFormRepository forms, ParticipantRepository participants, JsonMapper json,
                            Users users, TableProjectChanges changes, Limits limits) {
        this.limits = limits;
        this.changes = changes;
        this.projects = projects;
        this.tables = tables;
        this.forms = forms;
        this.participants = participants;
        this.json = json;
        this.users = users;
        this.json5 = Json5.reader(json);
        this.uploads = new GeneratorUploads(json, json5);
    }

    // ---- projects

    @Transactional(readOnly = true)
    public @NonNull GeneratorProjectsDto myProjects(ParticipantPrincipal actor, @Nullable String owner) {
        Authorization.requireGm(actor);
        if (owner == null) {
            return new GeneratorProjectsDto(false, List.of());
        }
        return new GeneratorProjectsDto(true, projects.findByOwnerOrderByNameAsc(owner).stream()
                .map(p -> toDto(p, owner))
                .toList());
    }

    @Transactional(readOnly = true)
    public @NonNull List<GeneratorProjectDto> searchPublic(ParticipantPrincipal actor, @Nullable String owner,
                                                           @Nullable String query) {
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
        String description = request.description() == null ? "" : request.description().strip();
        requireLengths(name, null, description, null);
        requireNoProject(owner, name);
        GeneratorProject project = new GeneratorProject(owner, displayName(actor), name);
        project.setDescription(description);
        project.setPublicProject(request.isPublic());
        // Last, as it holds the user's row
        GeneratorOwner.userOf(owner).ifPresent(users::requireMayReceive);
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
        String description = request.description() == null ? "" : request.description().strip();
        requireLengths(name, project.getName(), description, project.getDescription());
        project.setName(name);
        project.setDescription(description);
        project.setPublicProject(request.isPublic());
        touch(actor, project);
        return toDto(project, owner);
    }

    private void requireLengths(String name, @Nullable String nameBefore, String description,
                                @Nullable String descriptionBefore) {
        limits.requireLength(TABLE_NAME_LENGTH, "A project name", name, nameBefore);
        limits.requireLength(PROJECT_DESCRIPTION_LENGTH, "A project's description", description,
                descriptionBefore);
    }

    @Transactional
    public void delete(ParticipantPrincipal actor, String owner, UUID projectId) {
        projects.delete(owned(actor, owner, projectId));
        changes.changed(projectId);
    }

    /** The owner's projects, by name: for deleting them with their owner's account ({@link AccountDeletion}). */
    @Transactional(readOnly = true)
    public List<GeneratorProject> projectsOf(String owner) {
        return projects.findByOwnerOrderByNameAsc(owner);
    }

    /** Deletes a project with its tables and forms, without asking who wants it: for the server's own housekeeping. */
    @Transactional
    public void deleteProject(UUID projectId) {
        projects.deleteById(projectId);
        changes.changed(projectId);
    }

    // ---- tables

    @Transactional(readOnly = true)
    public @NonNull List<GeneratorTableSummaryDto> tables(ParticipantPrincipal actor, String owner, UUID projectId) {
        readable(actor, owner, projectId);
        return tables.findByProjectIdOrderByNameAsc(projectId).stream()
                .map(t -> new GeneratorTableSummaryDto(t.getName(), t.getUpdatedAt(), t.getProblem()))
                .toList();
    }

    @Transactional(readOnly = true)
    public @NonNull GeneratorTableDto table(ParticipantPrincipal actor, String owner, UUID projectId, String name) {
        readable(actor, owner, projectId);
        GeneratorTable table = findTable(projectId, name);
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
    public @NonNull GeneratorTableDto createTable(ParticipantPrincipal actor, String owner, UUID projectId,
                                                  String name) {
        GeneratorProject project = owned(actor, owner, projectId);
        String trimmed = TableJson.tableName(name);
        TableJson content = new TableJson(trimmed,
                List.of(new EntryJson(1, null, "", null, null, null, null, null, null)), List.of());
        requireValid(projectId, content, tableNames(projectId));
        limits.requireLength(TABLE_NAME_LENGTH, "A table name", trimmed, null);
        requireNoTable(projectId, trimmed);
        GeneratorTable table = tables.save(new GeneratorTable(projectId, trimmed, write(content)));
        touch(actor, project);
        return new GeneratorTableDto(table.getName(), content, List.of(), table.getUpdatedAt());
    }

    /**
     * Saves the table under {@code name}; a different name in the content renames it.
     */
    @Transactional
    public @NonNull GeneratorTableDto saveTable(ParticipantPrincipal actor, String owner, UUID projectId, String name,
                                                TableJson content) {
        GeneratorProject project = owned(actor, owner, projectId);
        GeneratorTable table = findTable(projectId, name);
        if (content == null) {
            throw Errors.badRequest("No table");
        }
        String newName = content.name() == null ? name : TableJson.tableName(content.name());
        TableJson named = content.withTableNames().withName(newName);
        if (!newName.equals(name)) {
            if (newName.length() > MAX_NAME_LENGTH) {
                throw Errors.badRequest("A table name has at most %d characters".formatted(MAX_NAME_LENGTH));
            }
            limits.requireLength(TABLE_NAME_LENGTH, "A table name", newName, name);
            requireNoTable(projectId, newName);
        }
        String tooMany = tooManyRows(named, table);
        if (tooMany != null) {
            throw Errors.overLimit(tooMany);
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
        GeneratorTable table = findTable(projectId, name);
        tables.delete(table);
        touch(actor, project);
    }

    // ---- forms

    @Transactional(readOnly = true)
    public @NonNull List<GeneratorFormSummaryDto> forms(ParticipantPrincipal actor, String owner, UUID projectId) {
        readable(actor, owner, projectId);
        return forms.findByProjectIdOrderByNameAsc(projectId).stream()
                .map(f -> new GeneratorFormSummaryDto(f.getName(), f.getUpdatedAt()))
                .toList();
    }

    /**
     * The texts the project's tables and forms are found by in its search: a table's {@link TableJson#searchLines()
     * lines} (one that cannot be read, kept to be fixed or saved before it was checked: the text it was stored with)
     * and a form's own text.
     */
    @Transactional(readOnly = true)
    public @NonNull GeneratorSearchTextsDto texts(ParticipantPrincipal actor, String owner, UUID projectId) {
        readable(actor, owner, projectId);
        Map<String, String> tableTexts = new LinkedHashMap<>();
        Map<String, List<String>> tableLabels = new LinkedHashMap<>();
        for (GeneratorTable table : tables.findByProjectIdOrderByNameAsc(projectId)) {
            TableJson content = GeneratorRolls.readTable(json, table);
            tableTexts.put(table.getName(),
                    content == null ? table.getContent() : String.join("\n", content.searchLines()));
            if (content != null && !content.labels().isEmpty()) {
                tableLabels.put(table.getName(), content.labels());
            }
        }
        Map<String, String> formTexts = new LinkedHashMap<>();
        for (GeneratorForm form : forms.findByProjectIdOrderByNameAsc(projectId)) {
            formTexts.put(form.getName(), form.getContent());
        }
        return new GeneratorSearchTextsDto(tableTexts, formTexts, tableLabels);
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
        limits.requireLength(TABLE_NAME_LENGTH, "A form name", name, null);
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
        limits.requireLength(TABLE_NAME_LENGTH, "A form name", newName, name);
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
            TableJson content = GeneratorRolls.readTable(json, table);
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
    public @NonNull GeneratorUploadResult upload(ParticipantPrincipal actor, String owner, UUID projectId,
                                                 Map<String, byte[]> files, boolean replace,
                                                 Map<String, FileKind> kinds) {
        GeneratorProject project = owned(actor, owner, projectId);
        List<String> errors = new ArrayList<>();
        GeneratorUploads.Found found = uploads.read(files, kinds, errors);
        if (!found.undecided.isEmpty()) {
            return new GeneratorUploadResult(List.of(), List.of(), List.of(), errors, found.undecided, List.of());
        }
        leaveOutLongNames(found.tables, name -> tables.findByProjectIdAndName(projectId, name).isPresent(), errors);
        leaveOutLongNames(found.toFix, name -> tables.findByProjectIdAndName(projectId, name).isPresent(), errors);
        leaveOutLongNames(found.forms, name -> forms.findByProjectIdAndName(projectId, name).isPresent(), errors);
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
            String tooMany = tooManyRows(content, tables.findByProjectIdAndName(projectId, name).orElse(null));
            if (tooMany != null) {
                errors.add(name + ": " + tooMany);
                return;
            }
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
     * Takes away the uploaded tables or forms whose names are longer than the limit in force, saying so in
     * {@code errors}; not one that is there already, which had its name when longer ones were taken.
     */
    private void leaveOutLongNames(Map<String, ?> uploaded, Predicate<String> isThere, List<String> errors) {
        long most = limits.of(TABLE_NAME_LENGTH);
        uploaded.keySet().removeIf(name -> {
            boolean tooLong = name.length() > most && !isThere.test(name);
            if (tooLong) {
                errors.add(name + ": The name can be at most " + most + " characters");
            }
            return tooLong;
        });
    }

    /**
     * Why the table has too many rows, or null. One with no more than {@code before}, the table it takes the place of,
     * may stay: it was made when more were taken.
     */
    private @Nullable String tooManyRows(TableJson content, @Nullable GeneratorTable before) {
        int rows = content.rows();
        long most = limits.of(TABLE_ROWS);
        if (rows <= most) {
            return null;
        }
        TableJson stored = before == null ? null : GeneratorRolls.readTable(json, before);
        return stored != null && rows <= stored.rows() ? null
                : "A table can have at most " + most + " rows, counting its sub-tables'";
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
                zip.write(StoredJson.withoutNul(table.getContent()).getBytes(StandardCharsets.UTF_8));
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

    // ---- for campaigns: the projects they link to

    /**
     * A project a campaign links to, with the names of its tables and its forms, whoever owns it: linking it gave the
     * campaign's GMs the use of it (see {@link CampaignTables}). Listed as gone when there is no such project.
     */
    @Transactional(readOnly = true)
    public CampaignTablesProjectDto linkedProject(UUID projectId) {
        return projects.findById(projectId)
                .map(project -> new CampaignTablesProjectDto(project.getId(), project.getName(),
                        tables.findNamesByProjectId(projectId).stream().sorted().toList(),
                        forms.findByProjectIdOrderByNameAsc(projectId).stream()
                                .map(f -> new CampaignTablesProjectDto.Form(f.getName(), f.getContent()))
                                .toList()))
                .orElseGet(() -> CampaignTablesProjectDto.gone(projectId));
    }

    // ---- helpers

    private GeneratorProject readable(ParticipantPrincipal actor, String owner, UUID projectId) {
        return readable(projects, actor, owner, projectId);
    }

    /**
     * The project, which a game master may read: their own ({@code owner}), or a public one; 404 for any other, as for
     * one there is none of.
     */
    static GeneratorProject readable(GeneratorProjectRepository projects, ParticipantPrincipal actor, String owner,
                                     UUID projectId) {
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

    /** Marks the project as changed now, by the actor: what is kept read of it is no longer current. */
    private void touch(ParticipantPrincipal actor, GeneratorProject project) {
        project.setOwnerName(displayName(actor));
        project.setUpdatedAt(Instant.now());
        changes.changed(project.getId());
    }

    /**
     * The actor's name as last saved: asked of the database, as reading it in memory in a transaction that changes
     * something would wait for the campaign's turn, with this transaction's connection.
     */
    private String displayName(ParticipantPrincipal actor) {
        return Optional.ofNullable(participants.findCommitted(Set.of(actor.participantId())).get(actor.participantId()))
                .map(Participant::getDisplayName).orElse("Game master");
    }

    private @NonNull GeneratorProjectDto toDto(GeneratorProject project, String owner) {
        return new GeneratorProjectDto(project.getId(), project.getName(), project.getDescription(),
                project.isPublicProject(), project.getOwnerName(), project.getOwner().equals(owner),
                tables.countByProjectId(project.getId()), forms.countByProjectId(project.getId()),
                project.getUpdatedAt());
    }

    private @NonNull GeneratorFormDto toDto(GeneratorForm form) {
        return new GeneratorFormDto(form.getName(), form.getContent(),
                FormFiller.validate(form.getContent(), tableNames(form.getProjectId())), form.getUpdatedAt());
    }

    /** The project's table of the name; 404 when it has none. */
    private @NonNull GeneratorTable findTable(UUID projectId, String name) {
        return tables.findByProjectIdAndName(projectId, name)
                .orElseThrow(() -> Errors.notFound("No table called " + name));
    }

    private GeneratorForm findForm(UUID projectId, String name) {
        return findForm(forms, projectId, name);
    }

    /** The project's form of the name; 404 when it has none. */
    static @NonNull GeneratorForm findForm(GeneratorFormRepository forms, UUID projectId, String name) {
        return forms.findByProjectIdAndName(projectId, name)
                .orElseThrow(() -> Errors.notFound("No form called " + name));
    }

    /**
     * The form name, with {@code .txt} when it has no extension; it is a file name, without folders.
     */
    static String formName(@Nullable String requested) {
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

    private static String formContent(@Nullable String content) {
        String text = content == null ? "" : content;
        if (text.length() > GeneratorUploads.MAX_FORM_CHARS) {
            throw Errors.badRequest("A form has at most %d characters".formatted(GeneratorUploads.MAX_FORM_CHARS));
        }
        return text;
    }

    static @NonNull String extension(String fileName) {
        int dot = fileName.lastIndexOf('.');
        return dot > 0 && dot < fileName.length() - 1 ? fileName.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
    }

    /** The names of the project's tables, to change as the caller likes. */
    private @NonNull Set<String> tableNames(UUID projectId) {
        return new HashSet<>(tables.findNamesByProjectId(projectId));
    }

    /** The names of the project's forms, to change as the caller likes. */
    private @NonNull Set<String> formNames(UUID projectId) {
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
        return GeneratorRolls.parse(json, table);
    }

    private String write(TableJson content) {
        return json.writeValueAsString(content);
    }
}
