package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.GeneratorForm;
import se.eris.rrpg.remoterpg.domain.GeneratorProject;
import se.eris.rrpg.remoterpg.domain.GeneratorTable;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorMadeDto;
import se.eris.rrpg.remoterpg.dto.GeneratorRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorRollResultDto;
import se.eris.rrpg.remoterpg.dto.GeneratorVariableDto;
import se.eris.rrpg.remoterpg.generator.FormFiller;
import se.eris.rrpg.remoterpg.generator.FormLabels;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.generator.TableVariables;
import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.BasicEvaluator;
import se.eris.rrpg.remoterpg.generator.engine.Evaluator;
import se.eris.rrpg.remoterpg.generator.engine.FormsToRoll;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.RollBudget;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import se.eris.rrpg.remoterpg.generator.engine.RollResult;
import se.eris.rrpg.remoterpg.generator.engine.VariableNotInContextException;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEvaluation;
import se.eris.rrpg.remoterpg.repository.GeneratorFormRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorProjectRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorTableRepository;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.StoredJson;
import tools.jackson.databind.json.JsonMapper;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * Rolling on the game masters' random table projects (see {@link GeneratorService} for the projects themselves, and
 * who may use them): a table rolled, a form filled in, the variables a table reads, and the tables a campaign's derived
 * values roll on. The tables rolled on lately are kept read ({@link ParsedTables}).
 * <p>
 * Reading tables and rolling on them may take seconds, so no connection to the database is held meanwhile: each
 * question to it is asked in a short transaction of its own ({@link PlayState#aside(java.util.function.Supplier)}).
 * What reads and rolls is in none, or, for a campaign's derived values, in one that has asked the database nothing.
 */
@Service
public class GeneratorRolls {

    private static final int MAX_ROLLS = 100;
    /** The most forms that the rows of the tables rolled by one request have filled in. */
    private static final int MAX_MADE = 100;

    private final GeneratorProjectRepository projects;
    private final GeneratorTableRepository tables;
    private final GeneratorFormRepository forms;
    private final JsonMapper json;
    private final Evaluator evaluator;
    private final ParsedTables parsed;
    private final PlayState state;
    private final Limits limits;
    private final TableSizes sizes;

    public GeneratorRolls(GeneratorProjectRepository projects, GeneratorTableRepository tables,
                          GeneratorFormRepository forms, JsonMapper json, TableProjectChanges changes,
                          PlayState state, CampaignOrder order, Limits limits, Processors places) {
        this.limits = limits;
        this.sizes = new TableSizes(projectId -> state.aside(() -> tables.sizeOnceRead(projectId)), changes);
        this.state = state;
        this.projects = projects;
        this.tables = tables;
        this.forms = forms;
        this.json = json;
        this.evaluator = new BasicEvaluator();
        this.parsed = new ParsedTables(projectId -> {
            sizes.of(projectId); // known from now on, so that rolling on what is kept asks for nothing
            return state.aside(() -> tables.findStoredByProjectId(projectId));
        }, this::requireRollable,
                table -> parse(json, table.name(), table.content()), changes,
                () -> order.hasTurn() ? ParsedTables.LONGEST_WAIT_WITH_TURN : ParsedTables.LONGEST_WAIT, places);
    }

    /**
     * The form filled in {@code times} times, each with rolls of its own.
     */
    public List<String> rollForm(ParticipantPrincipal actor, String owner, UUID projectId, String name,
                                 GeneratorFormRollRequest request) {
        return fill(readable(actor, owner, projectId), name, request, asker(actor, owner));
    }

    /**
     * The form of a project a campaign links to filled in as {@link #rollForm} fills it in, whoever owns the project:
     * linking it gave the campaign's GMs the use of it (see {@link CampaignTables}, which checks the link). 404 when
     * the project is gone.
     *
     * @param asker who it counts for (see {@link HeavyWork#keyOf})
     */
    public List<String> rollLinkedForm(UUID projectId, String name, @Nullable GeneratorFormRollRequest request,
                                       String asker) {
        requireRollable(projectId);
        // From what is kept read of the project while nothing of it changed: the database is asked the first time.
        List<Table> kept = parsed.kept(projectId);
        if (kept == null) {
            return fill(state.aside(() -> projects.findById(projectId))
                    .orElseThrow(() -> Errors.notFound("No such project")), name, request, asker);
        }
        return fill(form(projectId, name), name, request, kept);
    }

    /** The project's form filled in {@code times} times, each with rolls of its own; 404 when it has no such form. */
    private List<String> fill(GeneratorProject project, String name, @Nullable GeneratorFormRollRequest request,
                              String asker) {
        return fill(form(project.getId(), name), name, request, modelsOf(project, asker));
    }

    /** The project's tables to roll on by itself; refused when they count as larger than those of a campaign may. */
    private List<Table> modelsOf(GeneratorProject project, String asker) {
        requireRollable(project.getId());
        try {
            return parsed.models(project, asker, parsed.until());
        } catch (TablesTooLargeException e) { // it grew meanwhile
            throw Errors.overLimit(e.toRollOnOne());
        }
    }

    private void requireRollable(UUID projectId) {
        try {
            requireRollable(sizes.of(projectId));
        } catch (TablesTooLargeException e) {
            throw Errors.overLimit(e.toRollOnOne());
        }
    }

    private void requireRollable(long size) {
        long most = limits.of(Limit.CAMPAIGN_TABLE_BYTES);
        if (size > most) {
            throw new TablesTooLargeException(size, most);
        }
    }

    /** As {@link HeavyWork} counts, but by campaign where nobody signs in, as the sheets of a campaign count too. */
    private String asker(ParticipantPrincipal actor, @Nullable String owner) {
        return owner == null || owner.equals(GeneratorOwner.LOCAL)
                ? HeavyWork.campaignKeyOf(actor.sessionId(), state) : owner;
    }

    private GeneratorForm form(UUID projectId, String name) {
        return parsed.form(projectId, name,
                () -> state.aside(() -> GeneratorService.findForm(forms, projectId, name)));
    }

    private GeneratorProject readable(ParticipantPrincipal actor, String owner, UUID projectId) {
        return state.aside(() -> GeneratorService.readable(projects, actor, owner, projectId));
    }

    private Optional<GeneratorTable> table(UUID projectId, String name) {
        return state.aside(() -> tables.findByProjectIdAndName(projectId, name));
    }

    private List<String> fill(GeneratorForm form, String name, @Nullable GeneratorFormRollRequest request,
                              List<Table> models) {
        int times = rollTimes(request == null ? null : request.times());
        // Every tag of every time the form is filled in draws on one budget: a request has a bound however it is made.
        RollBudget.Output output = new RollBudget.Output();
        List<String> results = new ArrayList<>(times);
        for (int i = 0; i < times; i++) {
            try {
                String filled = FormFiller.fill(form.getContent(), FormLabels.isYaml(form.getName()), models, evaluator, output);
                output.spend(name, filled.length());
                results.add(filled);
            } catch (IllegalArgumentException | IllegalStateException e) {
                throw Errors.badRequest(e.getMessage());
            }
        }
        return results;
    }

    public List<GeneratorRollResultDto> roll(ParticipantPrincipal actor, String owner, UUID projectId,
                                             GeneratorRollRequest request) {
        GeneratorProject project = readable(actor, owner, projectId);
        int times = rollTimes(request.times());
        table(projectId, request.table())
                .filter(table -> table.getProblem() != null)
                .ifPresent(table -> {
                    throw Errors.badRequest("Table %s needs fixing in the Raw tab first: %s"
                            .formatted(table.getName(), table.getProblem()));
                });
        List<Table> models = modelsOf(project, asker(actor, owner));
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
            String text = formTexts.computeIfAbsent(roll.form(), name -> state
                    .aside(() -> forms.findByProjectIdAndName(projectId, name))
                    .map(GeneratorForm::getContent)
                    .orElseThrow(() -> new IllegalArgumentException(
                            "Table %s rolls the form %s, which the project does not have"
                                    .formatted(roll.table(), name))));
            for (int i = 0; i < roll.count(); i++) {
                String filled = FormFiller.fill(text, FormLabels.isYaml(roll.form()), models, evaluator, output);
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
    public @NonNull List<GeneratorVariableDto> tableVariables(ParticipantPrincipal actor, String owner, UUID projectId,
                                                              String name) {
        state.aside(() -> {
            GeneratorService.readable(projects, actor, owner, projectId);
            if (!tables.existsByProjectIdAndName(projectId, name)) {
                throw Errors.notFound("No table called " + name);
            }
        });
        requireRollable(projectId); // it may roll all the others, which are read then
        return variablesOf(projectId, name).stream()
                .map(v -> new GeneratorVariableDto(v.name(), v.required(), v.text()))
                .toList();
    }

    private List<TableVariables.Variable> variablesOf(UUID projectId, String table) {
        return TableVariables.of(table, name -> table(projectId, name)
                .map(stored -> readTable(json, stored))
                .orElse(null));
    }

    /** How a value is given to a variable the table reads: a text in quotes, or a number. */
    private String example(UUID projectId, String table, String variable) {
        boolean text = variablesOf(projectId, table).stream().anyMatch(v -> v.name().equals(variable) && v.text());
        return variable + (text ? "='...'" : "=10");
    }

    private static int rollTimes(@Nullable Integer requested) {
        int times = requested == null ? 1 : requested;
        if (times < 1 || times > MAX_ROLLS) {
            throw Errors.badRequest("Roll 1 to %d times".formatted(MAX_ROLLS));
        }
        return times;
    }

    // ---- for campaigns: the tables their derived values roll on

    /** Whether {@code owner} may read the project: theirs, or public. */
    public boolean readableBy(String owner, UUID projectId) {
        return state.aside(() -> projects.findById(projectId))
                .map(p -> p.isPublicProject() || p.getOwner().equals(owner))
                .orElse(false);
    }

    /** The names of the project's tables (none when it is gone). */
    public @NonNull Set<String> tableNamesOf(UUID projectId) {
        return new HashSet<>(state.aside(() -> tables.findNamesByProjectId(projectId)));
    }

    /** How large the project's tables count as, for the limit on those of a campaign's projects together. */
    long sizeOf(UUID projectId) {
        return sizes.of(projectId);
    }

    /**
     * Refuses to roll on the tables of a campaign's projects when they count as larger together than the limit in
     * force ({@link TableSizes}): read, they take up to twelve times that in memory. A roll on one project by itself
     * may read as much, whatever else the campaign links to.
     *
     * @throws TablesTooLargeException when they are
     */
    void requireRollable(List<UUID> projectIds) {
        requireRollable(sizes.of(projectIds));
    }

    /**
     * Refuses to link a campaign to {@code projectIds} in place of {@code linked} when their tables would be larger
     * together than the limit in force. What makes them no larger than they were passes, so that a campaign above the
     * limit can still save everything else, and remove one project at a time.
     */
    void requireLinkable(List<UUID> projectIds, List<UUID> linked) {
        long most = limits.of(Limit.CAMPAIGN_TABLE_BYTES);
        long bytes = sizes.of(projectIds);
        if (bytes > most && bytes > sizes.of(linked)) {
            throw Errors.overLimit("The tables of a campaign's projects can be at most "
                    + GeneratorService.megabytes(most) + " MB together, and these are "
                    + GeneratorService.megabytes(bytes) + " MB. Remove a project, or use smaller ones");
        }
    }

    /**
     * The project's tables to roll on, whoever asks: a campaign was linked to it by a GM who could read it.
     *
     * @param until when who asks has waited long enough ({@link ParsedTables#until})
     * @throws IllegalArgumentException when the project is gone or a table cannot be read
     */
    private List<Table> tablesOf(UUID projectId, String asker, long until) {
        List<Table> kept = parsed.kept(projectId);
        if (kept != null) {
            return kept;
        }
        GeneratorProject project = state.aside(() -> projects.findById(projectId))
                .orElseThrow(() -> new IllegalArgumentException("The tables project is gone"));
        try {
            return parsed.models(project, asker, until);
        } catch (ResponseStatusException e) {
            throw new IllegalArgumentException(e.getStatusCode() == HttpStatus.TOO_MANY_REQUESTS
                    ? DerivedValues.NOT_IN_TIME : e.getReason(), e);
        }
    }

    /**
     * The tables of the projects to roll on: of tables with the same name, the one of the project first in the list.
     * For all of them together who asks waits no longer than for one.
     *
     * @param asker who the reading counts for (see {@link HeavyWork#keyOf})
     * @throws TablesTooLargeException  when they are too large together, as they are now or as they were read
     * @throws IllegalArgumentException when a project is gone or a table cannot be read
     */
    public @NonNull List<Table> tablesOf(List<UUID> projectIds, String asker) {
        Map<String, Table> byName = new LinkedHashMap<>();
        List<List<Table>> read = new ArrayList<>();
        long until = parsed.until();
        for (UUID projectId : projectIds) {
            requireRollable(projectIds); // each time, as one may have grown while the others were read
            requireRoomBeside(read, projectId);
            List<Table> ofProject = tablesOf(projectId, asker, until);
            read.add(ofProject);
            requireRollable(sizeOf(read));
            for (Table table : ofProject) {
                byName.putIfAbsent(table.getName(), table);
            }
        }
        return new ReadTables(List.copyOf(byName.values()), sizeOf(read), read);
    }

    /**
     * Refuses to read the project's tables for a request that has {@code read} those of others, when they would be more
     * together than the limit in force: they may have shrunk, or be linked no longer, since they were read.
     *
     * @throws TablesTooLargeException when they would be
     */
    void requireRoomBeside(Collection<List<Table>> read, UUID projectId) {
        requireRollable(sizeOf(read) + sizes.of(projectId));
    }

    /** As {@link #requireRoomBeside(Collection, UUID)}, for tables read now, which count as they were read. */
    void requireRoomBeside(Collection<List<Table>> read, List<Table> now) {
        requireRollable(sizeOf(read) + ReadTables.sizeOf(now));
    }

    private static long sizeOf(Collection<List<Table>> read) {
        return read.stream().mapToLong(ReadTables::sizeOf).sum();
    }

    /** A stored table's content, named as the table is. */
    static TableJson parse(JsonMapper json, GeneratorTable table) {
        return parse(json, table.getName(), table.getContent());
    }

    private static TableJson parse(JsonMapper json, String name, String content) {
        return json.readValue(StoredJson.withoutNul(content), TableJson.class).withName(name);
    }

    /** The table's content, or null when it cannot be read: to be fixed, or saved before it was checked. */
    static @Nullable TableJson readTable(JsonMapper json, GeneratorTable table) {
        if (table.getProblem() != null) {
            return null;
        }
        try {
            return parse(json, table);
        } catch (RuntimeException e) {
            return null;
        }
    }
}
