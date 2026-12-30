package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.data.domain.Limit;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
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
import se.eris.rrpg.remoterpg.generator.Messages;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.generator.TableValidator;
import se.eris.rrpg.remoterpg.repository.GeneratorFormRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorProjectRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorTableRepository;
import se.eris.rrpg.remoterpg.repository.InProject;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.LetIn;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.StoredJson;
import tools.jackson.core.JacksonException;
import tools.jackson.core.StreamWriteFeature;
import tools.jackson.databind.SerializationFeature;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import java.util.stream.Stream;

import static se.eris.rrpg.remoterpg.service.Limit.FORMS_PER_PROJECT;
import static se.eris.rrpg.remoterpg.service.Limit.PROJECTS_PER_USER;
import static se.eris.rrpg.remoterpg.service.Limit.PROJECT_BYTES;
import static se.eris.rrpg.remoterpg.service.Limit.PROJECT_DESCRIPTION_LENGTH;
import static se.eris.rrpg.remoterpg.service.Limit.TABLES_PER_PROJECT;
import static se.eris.rrpg.remoterpg.service.Limit.TABLE_NAME_LENGTH;
import static se.eris.rrpg.remoterpg.service.Limit.TABLE_ROWS;

/**
 * The game masters' random table projects, apart from campaigns. {@code owner} is the caller's signed-in user (or the
 * local owner without the sign-in gate; see GeneratorOwner), null when they have none: they may then use public
 * projects only. What a caller asks for needs a game master; changes need the project's owner, reading the owner or a
 * public project. The one method without a caller (a project deleted by the server) says so. Rolling on the
 * projects' tables is {@link GeneratorRolls}'.
 * <p>
 * What may take long, reading and checking tables, is done outside a transaction, so that no connection to the database
 * is held meanwhile: such a method has no transaction of its own, but asks and saves in short ones ({@link PlayState}).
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
    private final PlayState state;
    private final LetIn letIn;
    /** Whose turn it is to change each project (by its id, see {@link #change}), or to make one for an owner. */
    private final CampaignOrder changing = new CampaignOrder();

    public GeneratorService(GeneratorProjectRepository projects, GeneratorTableRepository tables,
                            GeneratorFormRepository forms, ParticipantRepository participants, JsonMapper json,
                            Users users, TableProjectChanges changes, PlayState state, Limits limits, LetIn letIn) {
        this.letIn = letIn;
        this.limits = limits;
        this.state = state;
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
        return new GeneratorProjectsDto(true, toDtos(projects.findByOwnerOrderByNameAsc(owner), owner));
    }

    @Transactional(readOnly = true)
    public @NonNull List<GeneratorProjectDto> searchPublic(ParticipantPrincipal actor, @Nullable String owner,
                                                           @Nullable String query) {
        Authorization.requireGm(actor);
        String q = LikePatterns.escape(query == null ? "" : query.strip());
        return toDtos(projects.searchPublic(owner == null ? "" : owner, q, Limit.of(SEARCH_LIMIT)), owner);
    }

    @Transactional(readOnly = true)
    public GeneratorProjectDto project(ParticipantPrincipal actor, String owner, UUID projectId) {
        return toDto(readable(actor, owner, projectId), owner);
    }

    /** A new project; one owner's are made one at a time, so that together they stay within what each may have. */
    public GeneratorProjectDto create(ParticipantPrincipal actor, String owner, GeneratorProjectRequest request) {
        Authorization.requireGm(actor);
        if (owner == null) {
            throw Errors.forbidden("Sign in to have table projects of your own");
        }
        String name = request.name().strip();
        String description = request.description() == null ? "" : request.description().strip();
        requireLengths(name, null, description, null);
        return inTurn(UUID.nameUUIDFromBytes(owner.getBytes(StandardCharsets.UTF_8)), () -> {
            requireNoProject(owner, name);
            Limits.requireRoom(limits.noRoom(PROJECTS_PER_USER, projects.countByOwner(owner), 1), "Delete one first");
            GeneratorProject project = new GeneratorProject(owner, displayName(actor), name);
            project.setDescription(description);
            project.setPublicProject(request.isPublic());
            // Last, as it holds the user's row
            GeneratorOwner.userOf(owner).ifPresent(users::requireMayReceive);
            return toDto(projects.save(project), owner);
        });
    }

    public GeneratorProjectDto update(ParticipantPrincipal actor, String owner, UUID projectId,
                                      GeneratorProjectRequest request) {
        return change(actor, owner, projectId, () -> {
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
        });
    }

    private void requireLengths(String name, @Nullable String nameBefore, String description,
                                @Nullable String descriptionBefore) {
        limits.requireLength(TABLE_NAME_LENGTH, "A project name", name, nameBefore);
        limits.requireLength(PROJECT_DESCRIPTION_LENGTH, "A project's description", description,
                descriptionBefore);
    }

    public void delete(ParticipantPrincipal actor, String owner, UUID projectId) {
        change(actor, owner, projectId, () -> {
            projects.delete(owned(actor, owner, projectId));
            changes.changed(projectId);
            return null;
        });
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
        return tables.findListedByProjectId(projectId).stream()
                .map(t -> new GeneratorTableSummaryDto(t.name(), t.updatedAt(), listed(t.problem())))
                .toList();
    }

    public @NonNull GeneratorTableDto table(ParticipantPrincipal actor, String owner, UUID projectId, String name) {
        GeneratorTable table = state.aside(() -> {
            readable(actor, owner, projectId);
            return findTable(projectId, name);
        });
        if (table.getProblem() != null) {
            return new GeneratorTableDto(table.getName(), null, List.of(), table.getUpdatedAt(), table.getContent(),
                    table.getProblem());
        }
        TableJson content = parse(table);
        Names names = state.aside(() -> namesOf(projectId));
        TableValidator.Result result = TableValidator.validate(content, names.tables(), names.forms());
        // A table saved before a rule there is now may break it, which is to be known before it is changed
        List<String> said = Stream.concat(result.errors().stream(), result.warnings().stream()).toList();
        return new GeneratorTableDto(table.getName(), content, said, table.getUpdatedAt());
    }

    /**
     * A new table with one empty row.
     */
    public @NonNull GeneratorTableDto createTable(ParticipantPrincipal actor, String owner, UUID projectId,
                                                  String name) {
        return change(actor, owner, projectId, () -> {
            GeneratorProject project = owned(actor, owner, projectId);
            String trimmed = TableJson.tableName(name);
            TableJson content = new TableJson(trimmed,
                    List.of(new EntryJson(1, null, "", null, null, null, null, null, null)), List.of());
            requireValid(content, namesOf(projectId));
            limits.requireLength(TABLE_NAME_LENGTH, "A table name", trimmed, null);
            requireNoTable(projectId, trimmed);
            limits.requireRoom(TABLES_PER_PROJECT, tables.countByProjectId(projectId), 1);
            String text = write(content);
            requireSize("", bytesIn(projectId), sizeOf(text));
            GeneratorTable table = tables.save(new GeneratorTable(projectId, trimmed, text));
            touch(actor, project);
            return new GeneratorTableDto(table.getName(), content, List.of(), table.getUpdatedAt());
        });
    }

    /** The table a request's JSON holds, counted before it is read; null when it holds none. */
    public @Nullable TableJson tableIn(byte[] body) {
        JsonSize.TABLE.require(json, body, "The table");
        try {
            return json.readValue(body, TableJson.class);
        } catch (JacksonException e) {
            throw Errors.badRequest("Not in the table format: " + e.getOriginalMessage());
        }
    }

    /**
     * Saves the table under {@code name}; a different name in the content renames it.
     */
    public @NonNull GeneratorTableDto saveTable(ParticipantPrincipal actor, String owner, UUID projectId, String name,
                                                TableJson content) {
        Names names = state.aside(() -> {
            owned(actor, owner, projectId);
            findTable(projectId, name);
            return namesOf(projectId);
        });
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
            if (names.tables().contains(newName)) {
                throw tableExists(newName);
            }
        }
        Map<String, Instant> tooLarge = new HashMap<>();
        String tooMany = tooManyRows(projectId, name, named, tooLarge);
        if (tooMany != null) {
            throw Errors.overLimit(tooMany);
        }
        names.tables().remove(name);
        names.tables().add(newName);
        List<String> warnings = requireValid(named, names);
        String text = write(named);
        Instant now = Instant.now();
        change(actor, owner, projectId, () -> {
            // Again, as anything may have changed meanwhile
            GeneratorProject project = owned(actor, owner, projectId);
            GeneratorTable table = findTable(projectId, name);
            if (changedSince(tooLarge, name, table)) {
                throw Errors.overLimit(TOO_LARGE_AND_CHANGED);
            }
            if (!newName.equals(name)) {
                requireNoTable(projectId, newName);
            }
            requireSize("", bytesIn(projectId), sizeOf(text) - sizeOf(table.getContent()));
            table.setName(newName);
            table.setContent(text);
            table.setProblem(null);
            table.setUpdatedAt(now);
            touch(actor, project);
            return null;
        });
        return new GeneratorTableDto(newName, named, warnings, now);
    }

    public void deleteTable(ParticipantPrincipal actor, String owner, UUID projectId, String name) {
        change(actor, owner, projectId, () -> {
            GeneratorProject project = owned(actor, owner, projectId);
            GeneratorTable table = findTable(projectId, name);
            tables.delete(table);
            touch(actor, project);
            return null;
        });
    }

    // ---- forms

    @Transactional(readOnly = true)
    public @NonNull List<GeneratorFormSummaryDto> forms(ParticipantPrincipal actor, String owner, UUID projectId) {
        readable(actor, owner, projectId);
        return forms.findListedByProjectId(projectId).stream()
                .map(f -> new GeneratorFormSummaryDto(f.name(), f.updatedAt()))
                .toList();
    }

    /** The bytes that all the tables and forms of a project the actor may read take. */
    @Transactional(readOnly = true)
    public long size(ParticipantPrincipal actor, String owner, UUID projectId) {
        readable(actor, owner, projectId);
        return bytesIn(projectId);
    }

    /** The bytes that the forms of these projects take, whoever owns them. */
    @Transactional(readOnly = true)
    public long formBytes(List<UUID> projectIds) {
        return projectIds.stream().mapToLong(forms::bytesIn).sum();
    }

    /**
     * The texts the project's tables and forms are found by in its search: a table's {@link TableJson#searchLines()
     * lines} (one that cannot be read, kept to be fixed or saved before it was checked: the text it was stored with)
     * and a form's own text.
     */
    public @NonNull GeneratorSearchTextsDto texts(ParticipantPrincipal actor, String owner, UUID projectId) {
        Contents contents = contents(actor, owner, projectId);
        Map<String, String> tableTexts = new LinkedHashMap<>();
        Map<String, List<String>> tableLabels = new LinkedHashMap<>();
        for (GeneratorTable table : contents.tables()) {
            TableJson content = GeneratorRolls.readTable(json, table);
            tableTexts.put(table.getName(),
                    content == null ? table.getContent() : String.join("\n", content.searchLines()));
            if (content != null && !content.labels().isEmpty()) {
                tableLabels.put(table.getName(), content.labels());
            }
        }
        Map<String, String> formTexts = new LinkedHashMap<>();
        for (GeneratorForm form : contents.forms()) {
            formTexts.put(form.getName(), form.getContent());
        }
        return new GeneratorSearchTextsDto(tableTexts, formTexts, tableLabels);
    }

    public GeneratorFormDto form(ParticipantPrincipal actor, String owner, UUID projectId, String name) {
        GeneratorForm form = state.aside(() -> {
            readable(actor, owner, projectId);
            return findForm(projectId, name);
        });
        return toDto(form, state.aside(() -> tableNames(projectId)));
    }

    public GeneratorFormDto createForm(ParticipantPrincipal actor, String owner, UUID projectId,
                                       GeneratorFormRequest request) {
        state.aside(() -> {
            owned(actor, owner, projectId);
        });
        String name = formName(request.name());
        limits.requireLength(TABLE_NAME_LENGTH, "A form name", name, null);
        String content = formContent(request.content());
        GeneratorForm saved = change(actor, owner, projectId, () -> {
            GeneratorProject project = owned(actor, owner, projectId);
            requireNoForm(projectId, name);
            limits.requireRoom(FORMS_PER_PROJECT, forms.countByProjectId(projectId), 1);
            requireSize("", bytesIn(projectId), sizeOf(content));
            GeneratorForm form = forms.save(new GeneratorForm(projectId, name, content));
            touch(actor, project);
            return form;
        });
        return toDto(saved, state.aside(() -> tableNames(projectId)));
    }

    /**
     * Saves the form called {@code name}; another name in the request renames it, also in the rows of the project's
     * tables that have it filled in.
     */
    public GeneratorFormDto saveForm(ParticipantPrincipal actor, String owner, UUID projectId, String name,
                                     GeneratorFormRequest request) {
        String newName = formName(request.name());
        limits.requireLength(TABLE_NAME_LENGTH, "A form name", newName, name);
        String content = formContent(request.content());
        boolean renamed = !newName.equals(name);
        List<GeneratorTable> before = state.aside(() -> {
            owned(actor, owner, projectId);
            findForm(projectId, name);
            return renamed ? tables.findByProjectIdOrderByNameAsc(projectId) : List.of();
        });
        Map<String, String> rolling = renamed ? withFormRenamed(before, name, newName) : Map.of();
        GeneratorForm saved = change(actor, owner, projectId, () -> {
            GeneratorProject project = owned(actor, owner, projectId);
            GeneratorForm form = findForm(projectId, name);
            long size = bytesIn(projectId);
            long more = sizeOf(content) - sizeOf(form.getContent());
            if (renamed) {
                requireNoForm(projectId, newName);
                more += renameInTables(projectId, name, newName, before, rolling);
            }
            requireSize("", size, more);
            form.setName(newName);
            form.setContent(content);
            form.setUpdatedAt(Instant.now());
            touch(actor, project);
            return form;
        });
        return toDto(saved, state.aside(() -> tableNames(projectId)));
    }

    /**
     * The new content of those of the tables whose rows have the form filled in, by the table's name; a table that
     * cannot be read is left as it is.
     */
    private Map<String, String> withFormRenamed(List<GeneratorTable> all, String from, String to) {
        Map<String, String> renamed = new HashMap<>();
        for (GeneratorTable table : all) {
            TableJson content = GeneratorRolls.readTable(json, table);
            if (content != null && content.rollsForm(from)) {
                renamed.put(table.getName(), write(content.withFormRenamed(from, to)));
            }
        }
        return renamed;
    }

    /**
     * The form's new name in the rows that have it filled in: as worked out from the tables {@code before}, and worked
     * out here for those changed since. Returns how many bytes that adds to them.
     */
    private long renameInTables(UUID projectId, String from, String to, List<GeneratorTable> before,
                                Map<String, String> rolling) {
        Map<String, Instant> readAt = new HashMap<>();
        before.forEach(table -> readAt.put(table.getName(), table.getUpdatedAt()));
        Set<String> changed = new HashSet<>();
        Set<String> toLookAt = new HashSet<>(rolling.keySet());
        for (GeneratorTableRepository.Listed now : tables.findListedByProjectId(projectId)) {
            if (!now.updatedAt().equals(readAt.get(now.name()))) {
                changed.add(now.name());
                toLookAt.add(now.name());
            }
        }
        long more = 0;
        for (GeneratorTable table : tables.findByProjectIdAndNameIn(projectId, toLookAt)) {
            String renamed = !changed.contains(table.getName()) ? rolling.get(table.getName())
                    : withFormRenamed(List.of(table), from, to).get(table.getName());
            if (renamed != null) {
                more += sizeOf(renamed) - sizeOf(table.getContent());
                table.setContent(renamed);
                table.setUpdatedAt(Instant.now());
            }
        }
        return more;
    }

    public void deleteForm(ParticipantPrincipal actor, String owner, UUID projectId, String name) {
        change(actor, owner, projectId, () -> {
            GeneratorProject project = owned(actor, owner, projectId);
            forms.delete(findForm(projectId, name));
            touch(actor, project);
            return null;
        });
    }

    /** What a .json or .json5 file that is not clearly a table is, as the uploader says; SKIP leaves it out. */
    public enum FileKind { TABLE, FORM, SKIP }

    /** {@link #upload(ParticipantPrincipal, String, UUID, Map, boolean, Map)} with no file's kind given. */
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
     * <p>
     * Files that would make the project hold more than it may are refused all together, and nothing is saved: tables
     * roll each other, so some of them are of little use without the rest.
     */
    public @NonNull GeneratorUploadResult upload(ParticipantPrincipal actor, String owner, UUID projectId,
                                                 Map<String, byte[]> files, boolean replace,
                                                 Map<String, FileKind> kinds) {
        state.aside(() -> {
            owned(actor, owner, projectId);
        });
        List<String> errors = new ArrayList<>();
        GeneratorUploads.Found found = uploads.read(files, kinds, errors);
        if (!found.undecided.isEmpty()) {
            return new GeneratorUploadResult(List.of(), List.of(), List.of(), errors, found.undecided, List.of());
        }
        Names names = state.aside(() -> namesOf(projectId));
        leaveOutLongNames(found.tables, names.tables(), errors);
        leaveOutLongNames(found.toFix, names.tables(), errors);
        leaveOutLongNames(found.forms, names.forms(), errors);
        names.tables().addAll(found.tables.keySet());
        names.tables().addAll(found.toFix.keySet());
        names.forms().addAll(found.forms.keySet());
        Map<String, String> usable = new LinkedHashMap<>();
        Map<String, Instant> tooLarge = new HashMap<>();
        Kept kept = new Kept(replace, state.aside(() -> bytesIn(projectId)));
        found.tables.forEach((name, text) -> {
            TableJson content = json.readValue(text, TableJson.class); // one at a time, as it takes much memory
            String tooMany = tooManyRows(projectId, name, content, tooLarge);
            if (tooMany != null) {
                errors.add(name + ": " + tooMany);
                return;
            }
            List<String> wrong = TableValidator.errors(content, names.tables(), names.forms());
            if (!wrong.isEmpty()) {
                // Kept as it was uploaded, so it can be fixed in the Raw tab, when it is not too large to keep.
                String toFix = uploads.textToFix(content);
                String problem = cut(String.join("; ", wrong), MAX_PROBLEM);
                if (toFix != null) {
                    kept.add(toFix);
                    kept.add(problem);
                    found.toFix.put(name, new GeneratorUploads.ToFix(toFix, problem));
                } else {
                    errors.add(name + ": " + listed(problem) + "; too large to keep");
                }
                return;
            }
            kept.add(text);
            usable.put(name, text);
        });
        GeneratorUploadResult result = new GeneratorUploadResult(new ArrayList<>(), new ArrayList<>(),
                new ArrayList<>(), errors, List.of(), new ArrayList<>());
        change(actor, owner, projectId, () -> {
            saveUpload(actor, owned(actor, owner, projectId), usable, found, tooLarge, replace, result);
            return null;
        });
        return result;
    }

    /**
     * Takes away the uploaded tables or forms whose names are longer than the limit in force, saying so in
     * {@code errors}; not one of those {@code there} already, which had its name when longer ones were taken.
     */
    private void leaveOutLongNames(Map<String, ?> uploaded, Set<String> there, List<String> errors) {
        long most = limits.of(TABLE_NAME_LENGTH);
        uploaded.keySet().removeIf(name -> {
            boolean tooLong = name.length() > most && !there.contains(name);
            if (tooLong) {
                errors.add(name + ": The name can be at most " + most + " characters");
            }
            return tooLong;
        });
    }

    /**
     * Why the table has too many rows, or null. One with no more than the project's table of the {@code name}, which it
     * takes the place of, may stay: that was made when more were taken. It is asked for only when it matters, and read
     * without a connection to the database.
     *
     * @param tooLarge gets the table's name, and when the one it takes the place of was changed last, when it may stay
     *                 for that reason: it is to be there still, and unchanged, once this is saved
     */
    private @Nullable String tooManyRows(UUID projectId, String name, TableJson content,
                                         Map<String, Instant> tooLarge) {
        int rows = content.rows();
        long most = limits.of(TABLE_ROWS);
        if (rows <= most) {
            return null;
        }
        GeneratorTable before = state.aside(() -> tables.findByProjectIdAndName(projectId, name).orElse(null));
        TableJson stored = before == null ? null : GeneratorRolls.readTable(json, before);
        if (stored != null && rows <= stored.rows()) {
            tooLarge.put(name, before.getUpdatedAt());
            return null;
        }
        return "A table can have at most " + most + " rows, counting its sub-tables'";
    }

    private static final String TOO_LARGE_AND_CHANGED =
            "It has more rows than a table can have now, and was changed meanwhile";

    /** Whether the table may be above the limit only as {@code now} was, which is not there, or not as it was. */
    private static boolean changedSince(Map<String, Instant> tooLarge, String name, @Nullable GeneratorTable now) {
        Instant then = tooLarge.get(name);
        return then != null && (now == null || !then.equals(now.getUpdatedAt()));
    }

    /**
     * Saves what an upload holds, read and checked before: the tables that can be {@code usable}, those to fix and the
     * forms. One of a name the project has is replaced with {@code replace}, and is a conflict without. What became of
     * each is added to {@code result}.
     *
     * @param tooLarge the tables that may stay above the limit of rows (see {@link #tooManyRows})
     */
    private void saveUpload(ParticipantPrincipal actor, GeneratorProject project, Map<String, String> usable,
                            GeneratorUploads.Found found, Map<String, Instant> tooLarge, boolean replace,
                            GeneratorUploadResult result) {
        UUID projectId = project.getId();
        // Asked for once, not for each of up to thousands of files; and read only to be replaced
        Names there = namesOf(projectId);
        requireRoomFor(projectId, usable, found, there, replace);
        Map<String, GeneratorTable> oldTables = new HashMap<>();
        Map<String, GeneratorForm> oldForms = new HashMap<>();
        if (replace) {
            Set<String> tableNames = new HashSet<>(usable.keySet());
            tableNames.addAll(found.toFix.keySet());
            tables.findByProjectIdAndNameIn(projectId, tableNames).forEach(t -> oldTables.put(t.getName(), t));
            forms.findByProjectIdAndNameIn(projectId, found.forms.keySet())
                    .forEach(f -> oldForms.put(f.getName(), f));
        }
        usable.forEach((name, content) -> {
            boolean exists = there.tables().contains(name);
            if ((replace || !exists) && changedSince(tooLarge, name, oldTables.get(name))) {
                result.errors().add(name + ": " + TOO_LARGE_AND_CHANGED);
                return;
            }
            saveUploadedTable(projectId, name, content, null, exists, oldTables.get(name), result);
        });
        found.toFix.forEach((name, broken) -> {
            if (saveUploadedTable(projectId, name, broken.text(), broken.problem(), there.tables().contains(name),
                    oldTables.get(name), result)) {
                result.toFix().add(name + ": " + listed(broken.problem()));
            }
        });
        found.forms.forEach((name, content) -> {
            if (!there.forms().contains(name)) {
                forms.save(new GeneratorForm(projectId, name, content));
                result.added().add(name);
            } else if (oldForms.get(name) != null) {
                GeneratorForm existing = oldForms.get(name);
                existing.setContent(content);
                existing.setUpdatedAt(Instant.now());
                result.replaced().add(name);
            } else {
                result.conflicts().add(name);
            }
        });
        if (!result.added().isEmpty() || !result.replaced().isEmpty()) {
            touch(actor, project);
        }
    }

    /**
     * Refuses an upload after which the project would hold more than it may. What it would replace is counted before
     * the user is asked whether it may, so that a refusal does not come after some of the files were saved.
     */
    private void requireRoomFor(UUID projectId, Map<String, String> usable, GeneratorUploads.Found found,
                                Names there, boolean replace) {
        String nothing = nothingSaved(replace);
        Map<String, String> tableTexts = new HashMap<>(usable);
        found.toFix.forEach((name, broken) -> tableTexts.put(name, broken.text()));
        Added newTables = Added.of(tableTexts, there.tables());
        Added newForms = Added.of(found.forms, there.forms());
        requireRoom(nothing, TABLES_PER_PROJECT, there.tables().size(), newTables.count());
        requireRoom(nothing, FORMS_PER_PROJECT, there.forms().size(), newForms.count());
        long added = newTables.bytes() + newForms.bytes();
        long replaced = newTables.replacing() + newForms.replacing() - tables.bytesOf(projectId, tableTexts.keySet())
                - forms.bytesOf(projectId, found.forms.keySet());
        requireSize(nothing, bytesIn(projectId), added + (replace ? replaced : Math.max(0, replaced)));
    }

    /**
     * What uploaded texts would add to a project.
     *
     * @param count     how many of them have names the project does not have
     * @param bytes     the bytes of those
     * @param replacing the bytes of the others
     */
    private record Added(int count, long bytes, long replacing) {

        static Added of(Map<String, String> texts, Set<String> there) {
            int count = 0;
            long bytes = 0;
            long replacing = 0;
            for (Map.Entry<String, String> text : texts.entrySet()) {
                if (there.contains(text.getKey())) {
                    replacing += sizeOf(text.getValue());
                } else {
                    count++;
                    bytes += sizeOf(text.getValue());
                }
            }
            return new Added(count, bytes, replacing);
        }
    }

    private void requireRoom(String nothing, se.eris.rrpg.remoterpg.service.Limit limit, long present, long more) {
        String noRoom = limits.noRoom(limit, present, more);
        Limits.requireRoom(noRoom == null ? null : nothing + noRoom, null);
    }

    /**
     * Counts the tables of an upload as they are written to be saved, and refuses it as soon as they alone are more
     * than a project may hold, rather than keep them all until it is refused for that.
     */
    private final class Kept {
        private final boolean replace;
        /** What the project holds already: one above its limit may be given as much again, in place of it. */
        private final long present;
        private long bytes;

        private Kept(boolean replace, long present) {
            this.replace = replace;
            this.present = present;
        }

        private void add(String text) {
            bytes += sizeOf(text);
            if (bytes > present) {
                requireSize(nothingSaved(replace), 0, bytes);
            }
        }
    }

    /** Said first when an upload is refused. */
    private static String nothingSaved(boolean replace) {
        return replace ? "Nothing was replaced. " : "Nothing was added. ";
    }

    /**
     * Refuses {@code more} bytes in a project that holds {@code present} when it would hold more than it may;
     * {@code nothing} is said first. What takes none or gives some back always passes.
     */
    private void requireSize(String nothing, long present, long more) {
        long most = limits.of(PROJECT_BYTES);
        if (more <= 0 || present + more <= most) {
            return;
        }
        String mostSaid = megabytes(most);
        throw Errors.overLimit(nothing + (present > most
                ? "This project's tables and forms are " + megabytes(present) + " MB together and can be at most "
                        + mostSaid + " MB now; they stay, but cannot grow"
                : "This project's tables and forms can be at most " + mostSaid + " MB together, and this would make"
                        + " them " + megabytes(present + more)
                        + " MB. Delete some, or put some in another project"));
    }

    /** The megabytes in {@code bytes}, rounded up to a tenth, so that more than a limit never reads as the limit. */
    static @NonNull String megabytes(long bytes) {
        long tenths = Math.ceilDiv(bytes * 10, 1024L * 1024);
        return tenths / 10 + (tenths % 10 == 0 ? "" : "." + tenths % 10);
    }

    /** The bytes of all that the project holds, as the database counts them. */
    private long bytesIn(UUID projectId) {
        return tables.bytesIn(projectId) + forms.bytesIn(projectId);
    }

    /** The bytes the text takes in the database. */
    private static long sizeOf(String text) {
        return text.getBytes(StandardCharsets.UTF_8).length;
    }

    /** A table's problem as lists have it: its beginning, when it is long. */
    private static @Nullable String listed(@Nullable String problem) {
        return cut(problem, GeneratorTableRepository.PROBLEM_LISTED);
    }

    private static @Nullable String cut(@Nullable String text, int most) {
        return text == null ? null : Messages.cut(text, most);
    }

    /** How much of what is wrong with a table is kept with it: more shows once some of it is fixed. */
    static final int MAX_PROBLEM = 2_000;

    /**
     * Saves an uploaded table, as {@link #saveUpload} says; returns whether it was saved.
     *
     * @param existing the table it replaces; null for none, or when it may not ({@code exists})
     */
    private boolean saveUploadedTable(UUID projectId, String name, String content, @Nullable String problem,
                                      boolean exists, @Nullable GeneratorTable existing,
                                      GeneratorUploadResult result) {
        if (!exists) {
            GeneratorTable table = new GeneratorTable(projectId, name, content);
            table.setProblem(cut(problem, MAX_PROBLEM));
            tables.save(table);
            result.added().add(name);
            return true;
        }
        if (existing != null) {
            existing.setContent(content);
            existing.setProblem(cut(problem, MAX_PROBLEM));
            existing.setUpdatedAt(Instant.now());
            result.replaced().add(name);
            return true;
        }
        result.conflicts().add(name);
        return false;
    }

    /**
     * Writes every table of the project as a magic-item table file in a ZIP, and its forms in a forms folder.
     */
    public void download(ParticipantPrincipal actor, String owner, UUID projectId, OutputStream out)
            throws IOException {
        Contents contents = contents(actor, owner, projectId);
        ZipOutputStream zip = new ZipOutputStream(out);
        for (GeneratorTable table : contents.tables()) {
            if (table.getProblem() != null) {
                // as it was uploaded, to be fixed; JSON5 reads any of it that is JSON as well
                zip.putNextEntry(new ZipEntry(table.getName() + ".json5"));
                zip.write(StoredJson.withoutNul(table.getContent()).getBytes(StandardCharsets.UTF_8));
            } else {
                zip.putNextEntry(new ZipEntry(table.getName() + ".json"));
                // Straight to the archive: indented, a table may take many times what it does as stored
                json.writerWithDefaultPrettyPrinter().without(StreamWriteFeature.AUTO_CLOSE_TARGET)
                        .without(SerializationFeature.WRAP_EXCEPTIONS) // a refusal for its size comes as it is
                        .writeValue(zip, new TableJson.File(parse(table)));
            }
            zip.closeEntry();
        }
        for (GeneratorForm form : contents.forms()) {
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
     *
     * @param tableSize how large its tables count as ({@link GeneratorRolls#sizeOf})
     */
    @Transactional(readOnly = true)
    public CampaignTablesProjectDto linkedProject(UUID projectId, long tableSize) {
        return projects.findById(projectId)
                .map(project -> new CampaignTablesProjectDto(project.getId(), project.getName(),
                        tables.findNamesByProjectId(projectId).stream().sorted().toList(),
                        forms.findByProjectIdOrderByNameAsc(projectId).stream()
                                .map(f -> new CampaignTablesProjectDto.Form(f.getName(), f.getContent()))
                                .toList(), tableSize))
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

    /**
     * Changes the project in a transaction of its own, one change of a project at a time: the others wait here, without
     * a connection to the database, where they would each hold one while they waited for its row there. Who may not
     * change it is refused before that, so does not stand in its owner's way; {@code work} is to look again.
     */
    private <T extends @Nullable Object> T change(ParticipantPrincipal actor, String owner, UUID projectId,
                                                  Supplier<T> work) {
        state.aside(() -> {
            owned(actor, owner, projectId);
        });
        return inTurn(projectId, work);
    }

    /** How long a change waits for the others of its project; not final, so that a test need not wait as long. */
    @SuppressWarnings("FieldMayBeFinal")
    private Duration longestWait = Duration.ofSeconds(10);

    /**
     * What {@code work} gives, in a transaction of its own that begins once nobody else's of the same turn runs; 429
     * when that takes too long. A request that waited is checked again to count as it was let in ({@link LetIn}).
     */
    private <T extends @Nullable Object> T inTurn(UUID turn, Supplier<T> work) {
        boolean waited = !changing.tryLock(turn, Duration.ZERO);
        if (waited && !changing.tryLock(turn, longestWait)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Too many changes at once; try again in a moment");
        }
        try {
            if (waited) {
                HeavyWork.requireStillLetIn(letIn);
            }
            return state.inNewTransaction(work);
        } finally {
            changing.unlock(turn);
        }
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
            throw tableExists(name);
        }
    }

    private static ResponseStatusException tableExists(String name) {
        return Errors.badRequest("There is already a table called " + name);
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
        return toDtos(List.of(project), owner).getFirst();
    }

    /** The projects with how many tables and forms they have, counted at once for all of them. */
    private @NonNull List<GeneratorProjectDto> toDtos(List<GeneratorProject> listed, @Nullable String owner) {
        List<UUID> ids = listed.stream().map(GeneratorProject::getId).toList();
        Map<UUID, Long> tableCounts = byProject(tables.countByProjectIds(ids));
        Map<UUID, Long> formCounts = byProject(forms.countByProjectIds(ids));
        return listed.stream()
                .map(project -> new GeneratorProjectDto(project.getId(), project.getName(), project.getDescription(),
                        project.isPublicProject(), project.getOwnerName(), project.getOwner().equals(owner),
                        tableCounts.getOrDefault(project.getId(), 0L), formCounts.getOrDefault(project.getId(), 0L),
                        project.getUpdatedAt()))
                .toList();
    }

    private static Map<UUID, Long> byProject(List<InProject> counts) {
        return counts.stream().collect(Collectors.toMap(InProject::projectId, InProject::count));
    }

    private static @NonNull GeneratorFormDto toDto(GeneratorForm form, Set<String> tableNames) {
        return new GeneratorFormDto(form.getName(), form.getContent(),
                FormFiller.validate(form.getContent(), tableNames), form.getUpdatedAt());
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

    /** The names of a project's tables and forms, to change as the caller likes. */
    private record Names(Set<String> tables, Set<String> forms) {
    }

    private Names namesOf(UUID projectId) {
        return new Names(tableNames(projectId), formNames(projectId));
    }

    /** All that a project holds, by name. */
    private record Contents(List<GeneratorTable> tables, List<GeneratorForm> forms) {
    }

    /** All that a project the actor may read holds, to be read once the database has given it. */
    private Contents contents(ParticipantPrincipal actor, String owner, UUID projectId) {
        return state.aside(() -> {
            readable(actor, owner, projectId);
            return new Contents(tables.findByProjectIdOrderByNameAsc(projectId),
                    forms.findByProjectIdOrderByNameAsc(projectId));
        });
    }

    private static List<String> requireValid(TableJson content, Names names) {
        TableValidator.Result result = TableValidator.validate(content, names.tables(), names.forms());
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
