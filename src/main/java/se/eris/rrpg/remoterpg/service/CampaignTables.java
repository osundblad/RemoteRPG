package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.dto.CampaignTablesProjectDto;
import se.eris.rrpg.remoterpg.dto.CreatureRollDto;
import se.eris.rrpg.remoterpg.dto.CreatureRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRollRequest;
import se.eris.rrpg.remoterpg.generator.FormFiller;
import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.BasicEvaluator;
import se.eris.rrpg.remoterpg.generator.engine.Evaluator;
import se.eris.rrpg.remoterpg.generator.engine.MissingTableException;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.RollBudget;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEvaluation;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.IntStream;

/**
 * The table projects a campaign links to (its rules' {@code tablesProjectIds}, which its derived values roll on), as
 * its GMs use them: linking a project gives every GM of the campaign the use of its tables and forms, whoever owns it
 * and whether it is public or not, as the derived values roll on it for anybody. The creature library's forms are
 * filled in here, on the tables of all the linked projects together.
 */
@Service
public class CampaignTables {

    /** The most form texts one request fills in: a whole creature library. */
    public static final int MAX_ROLLED_FORMS = CampaignCreatures.MAX_CREATURES;
    /** The most times one request fills in each form text. */
    public static final int MAX_ROLL_TIMES = 100;
    /** The most texts one request fills in, all its forms' times together. */
    public static final int MAX_ROLLS = 4_000;

    private final GameSessionRepository sessions;
    private final GeneratorService generator;
    private final GeneratorRolls rolls;
    private final Evaluator evaluator = new BasicEvaluator();

    public CampaignTables(GameSessionRepository sessions, GeneratorService generator, GeneratorRolls rolls) {
        this.sessions = sessions;
        this.generator = generator;
        this.rolls = rolls;
    }

    /**
     * GM: the projects the campaign links to, in its order, each with the names of its tables and its forms; one that
     * is gone has no name, tables or forms.
     */
    @Transactional(readOnly = true)
    public @NonNull List<CampaignTablesProjectDto> projects(ParticipantPrincipal actor, UUID sessionId) {
        Authorization.requireGm(actor, sessionId);
        List<UUID> linked = linked(sessionId);
        // All of them before the first project is read, which holds this transaction's connection from then on
        List<Long> sizes = linked.stream().map(rolls::sizeOf).toList();
        return IntStream.range(0, linked.size())
                .mapToObj(i -> generator.linkedProject(linked.get(i), sizes.get(i))).toList();
    }

    /** GM: the bytes that the forms {@link #projects} lists take. */
    public long size(ParticipantPrincipal actor, UUID sessionId) {
        Authorization.requireGm(actor, sessionId);
        return generator.formBytes(linked(sessionId));
    }

    /**
     * GM: the form of a project the campaign links to, filled in as many times as asked (1 to 100), each with rolls of
     * its own, as the generator's own roll of the form fills it in and refuses it. 404 when the campaign does not link
     * to the project, or the project or the form is gone. It has no transaction, so that
     * no connection to the database is held while the form is filled in.
     */
    public List<String> rollForm(ParticipantPrincipal actor, UUID sessionId, UUID projectId, String name,
                                 GeneratorFormRollRequest request) {
        Authorization.requireGm(actor, sessionId);
        GameSession session = sessions.require(sessionId);
        if (!session.getRules().tablesProjectIds().contains(projectId)) {
            throw Errors.notFound("The campaign does not link to that table project");
        }
        return rolls.rollLinkedForm(projectId, name, request, askerOf(session));
    }

    /**
     * GM: each form text (a creature's, see {@link CampaignCreatures}) filled in {@code times} times, each time with
     * rolls of its own, on the tables of the projects the campaign links to (of tables with the same name, the one of
     * the project first in the campaign's list, as the derived values roll them). A text that cannot be filled in gets
     * what is wrong with it, said with the line of the tag or expression that failed when there is one, and the others
     * are filled in all the same; only the request's own limits, its time and what it makes in all
     * ({@link RollBudget.Output}, shared by all its texts), refuse it whole. It has no transaction, so that no
     * connection to the database is held while the texts are filled in.
     */
    public List<CreatureRollDto> rollForms(ParticipantPrincipal actor, UUID sessionId,
                                           @Nullable CreatureRollRequest request) {
        Authorization.requireGm(actor, sessionId);
        requireRollable(request);
        List<String> forms = request.forms();
        int times = timesOf(request);
        LinkedTables tables = linkedTables(sessions.require(sessionId));
        // Every tag of every text, each time it is filled in, draws on one budget: a request has a bound however it is
        // made.
        RollBudget.Output output = new RollBudget.Output();
        List<CreatureRollDto> results = new ArrayList<>(forms.size());
        for (int i = 0; i < forms.size(); i++) {
            results.add(fill(forms.get(i), times, tables, output, "form " + (i + 1)));
        }
        return results;
    }

    private static int timesOf(CreatureRollRequest request) {
        return request.times() == null ? 1 : request.times();
    }

    /** Refuses a request for more forms, or more of each, than {@link #rollForms} fills in: before it waits. */
    public static void requireRollable(@Nullable CreatureRollRequest request) {
        List<String> forms = request == null || request.forms() == null ? List.of() : request.forms();
        if (forms.isEmpty() || forms.size() > MAX_ROLLED_FORMS) {
            throw Errors.badRequest("Roll 1 to %d forms at once".formatted(MAX_ROLLED_FORMS));
        }
        int times = timesOf(request);
        if (times < 1 || times > MAX_ROLL_TIMES) {
            throw Errors.badRequest("Roll 1 to %d times".formatted(MAX_ROLL_TIMES));
        }
        if (forms.size() * times > MAX_ROLLS) {
            throw Errors.badRequest("Roll at most %d forms in all: fewer forms, or fewer times".formatted(MAX_ROLLS));
        }
        for (String form : forms) {
            if (form == null) {
                throw Errors.badRequest("Every form needs its text");
            }
            if (form.length() > CampaignCreatures.MAX_FORM_LENGTH) {
                throw Errors.badRequest("A form has at most %d characters".formatted(CampaignCreatures.MAX_FORM_LENGTH));
            }
        }
    }

    /**
     * GM: what one roll on a table of a project the campaign links to says, whoever owns the project. What it makes and
     * the time it takes count on {@code output}. {@code read} holds the tables of the projects read for the same request,
     * and is given those read now: a large project is kept nowhere else, and reading it takes long.
     *
     * @throws IllegalArgumentException when the campaign does not link to the project, or it is gone, has no such table
     *                                  or cannot be rolled on, or the tables of all the campaign's projects are too
     *                                  large together, as one request may roll on them all
     * @throws IllegalStateException    when the table cannot be rolled, or it takes too much
     * @throws ResponseStatusException  429 when too many projects are being read
     */
    @NonNull String rollTable(ParticipantPrincipal actor, UUID sessionId, UUID projectId, String table,
                              RollBudget.Output output, Map<UUID, List<Table>> read) {
        Authorization.requireGm(actor, sessionId);
        GameSession session = sessions.require(sessionId);
        if (!session.getRules().tablesProjectIds().contains(projectId)) {
            throw new IllegalArgumentException("the campaign does not link to its table project");
        }
        List<Table> all;
        try {
            List<UUID> linked = session.getRules().tablesProjectIds();
            rolls.requireRollable(linked);
            read.keySet().retainAll(linked); // one linked no longer is not rolled on again
            all = read.get(projectId);
            if (all == null) {
                rolls.requireRoomBeside(read.values(), projectId);
                all = tablesOf(List.of(projectId), session);
                rolls.requireRoomBeside(read.values(), all); // it may have grown before it was read
                read.put(projectId, all);
            }
        } catch (TablesTooLargeException e) {
            throw new IllegalArgumentException(e.toRoll(), e);
        }
        if (all.stream().noneMatch(one -> one.getName().equals(table))) {
            throw new IllegalArgumentException("its table project has no such table");
        }
        return TableEvaluation.fromTables(RollContext.of(evaluator, Parameters.from(List.of()),
                VariableContext.newInstance(), output), all).roll(table).string();
    }

    /** The form text filled in {@code times} times, or what is wrong with it; {@code what} names it in a limit's error. */
    private CreatureRollDto fill(String form, int times, LinkedTables tables, RollBudget.Output output, String what) {
        List<String> filled = new ArrayList<>(times);
        try {
            for (int i = 0; i < times; i++) {
                String text = FormFiller.fill(form, true, tables.list(), evaluator, output);
                output.spend(what, text.length());
                filled.add(text);
            }
        } catch (IllegalArgumentException | IllegalStateException e) {
            if (e instanceof RollBudget.RollTooLargeException && output.exhausted()) {
                throw Errors.badRequest(e.getMessage());
            }
            return CreatureRollDto.failed(problem(e, tables));
        }
        return CreatureRollDto.rolled(filled);
    }

    /** What is wrong with a text, as {@code e} says, and on which line when it says. */
    private static String problem(Throwable e, LinkedTables tables) {
        if (e instanceof FormFiller.LineException line) {
            return "Line %d: %s".formatted(line.line(), problem(line.getCause(), tables));
        }
        return e instanceof MissingTableException missing ? tables.missing(missing.getTableName()) : e.getMessage();
    }

    /**
     * The tables of the linked projects, to fill in forms with; none when the campaign links to none, or they cannot be
     * read (a project is gone, a table needs fixing, or they are too large together), which {@code unavailable} then
     * says.
     */
    private @NonNull LinkedTables linkedTables(GameSession session) {
        List<UUID> linked = session.getRules().tablesProjectIds();
        if (linked.isEmpty()) {
            return new LinkedTables(List.of(), "the campaign links to no table project");
        }
        try {
            return new LinkedTables(tablesOf(linked, session), null);
        } catch (TablesTooLargeException e) {
            return new LinkedTables(List.of(), e.toRoll(), true);
        } catch (IllegalArgumentException e) {
            return new LinkedTables(List.of(), "the campaign's table projects can't be rolled on (" + e.getMessage()
                    + ")");
        }
    }

    /**
     * The tables to fill in forms with, and why there are none when they cannot be had (null: they are all there);
     * {@code whole}: that says it all, whichever table a form rolls.
     */
    private record LinkedTables(List<Table> list, String unavailable, boolean whole) {

        private LinkedTables(List<Table> list, @Nullable String unavailable) {
            this(list, unavailable, false);
        }

        /** What a form that rolls the table {@code table}, which is not among them, is told. */
        @NonNull String missing(String table) {
            if (whole) {
                return unavailable;
            }
            return unavailable == null ? "No table %s in the campaign's table projects".formatted(table)
                    : "No table %s: %s".formatted(table, unavailable);
        }
    }

    /** The projects' tables, read for the campaign; 429 when too many others are being read. */
    private List<Table> tablesOf(List<UUID> projectIds, GameSession session) {
        try {
            return rolls.tablesOf(projectIds, askerOf(session));
        } catch (IllegalArgumentException e) {
            if (e.getCause() instanceof ResponseStatusException tooMany
                    && tooMany.getStatusCode() == HttpStatus.TOO_MANY_REQUESTS) {
                throw tooMany; // nothing is wrong with the projects: it is to be tried again
            }
            throw e;
        }
    }

    private static String askerOf(GameSession session) {
        return HeavyWork.keyOf(session.getId(), session.getOwnerUserId());
    }

    private List<UUID> linked(UUID sessionId) {
        return sessions.require(sessionId).getRules().tablesProjectIds();
    }
}
