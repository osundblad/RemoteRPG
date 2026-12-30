package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.GeneratorForm;
import se.eris.rrpg.remoterpg.domain.GeneratorProject;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import se.eris.rrpg.remoterpg.repository.GeneratorTableRepository;

import java.lang.ref.WeakReference;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.Function;
import java.util.function.LongConsumer;
import java.util.function.Supplier;
import java.util.function.ToLongFunction;

/** The tables of the projects rolled on lately, read and kept until a project changes (see {@link #models}). */
final class ParsedTables {

    /** The project's tables as stored; asked without keeping a connection while they are read. */
    private final Function<UUID, List<GeneratorTableRepository.Stored>> stored;
    /** Refuses to read tables that count as so large together. */
    private final LongConsumer refuseTooLarge;
    /** Reads a stored table. */
    private final Function<GeneratorTableRepository.Stored, TableJson> read;
    private final TableProjectChanges changes;

    /** How long who asks may wait now for a project to be read. */
    private final Supplier<Duration> wait;
    /**
     * The places in one of which a project is read, so that this bounds the processors and the memory that takes: that
     * of the roll or the sheet it is read for, which has one already, and so never waits for another here.
     */
    private final Processors places;

    ParsedTables(Function<UUID, List<GeneratorTableRepository.Stored>> stored, LongConsumer refuseTooLarge,
                 Function<GeneratorTableRepository.Stored, TableJson> read, TableProjectChanges changes,
                 Supplier<Duration> wait, Processors places) {
        this.places = places;
        this.wait = wait;
        this.stored = stored;
        this.refuseTooLarge = refuseTooLarge;
        this.read = read;
        this.changes = changes;
    }

    /**
     * The project's tables as kept read, when nothing of the project changed since ({@link TableProjectChanges}):
     * without asking the database for the project. Null when they are not kept, or no longer current.
     */
    @Nullable List<Table> kept(UUID projectId) {
        Parsed kept = asRead(projectId);
        return kept != null && kept.changes() == changes.of(projectId) ? kept.models() : null;
    }

    /**
     * A form of the project as kept read, when nothing of the project changed since; else read with {@code read}
     * (which throws when there is none) and kept, for the {@value #KEPT_FORMS} forms filled in last,
     * fewer when they are long.
     */
    GeneratorForm form(UUID projectId, String name, Supplier<GeneratorForm> read) {
        FormKey key = new FormKey(projectId, name);
        long count = changes.of(projectId);
        KeptForm kept;
        synchronized (forms) {
            kept = forms.get(key);
        }
        if (kept != null && kept.changes() == count) {
            return kept.form();
        }
        GeneratorForm form = read.get();
        synchronized (forms) {
            KeptForm before = forms.put(key, new KeptForm(count, form));
            formChars += length(form) - (before == null ? 0 : length(before.form()));
            Iterator<KeptForm> eldest = forms.values().iterator();
            while (formChars > MAX_FORM_CHARS || forms.size() > KEPT_FORMS) {
                formChars -= length(eldest.next().form());
                eldest.remove();
            }
        }
        return form;
    }

    private record FormKey(UUID projectId, String name) {
    }

    /** A form as read when its project had been changed {@code changes} times. */
    private record KeptForm(long changes, GeneratorForm form) {
    }

    private static int length(GeneratorForm form) {
        return form.getContent().length();
    }

    static final int KEPT_FORMS = 200;
    /** How many characters the kept forms have at most together: ten of the longest. */
    static final long MAX_FORM_CHARS = 2_000_000;
    /** The forms filled in last, the one used longest ago first. */
    private final Map<FormKey, KeptForm> forms = new LinkedHashMap<>(16, 0.75f, true);
    private long formChars;

    /**
     * The project's tables, ready to roll on. Reading them is costly for a large project, so what was read is kept
     * until the project changes (every change to its tables marks it and is counted, see
     * {@code GeneratorService.touch}), for the
     * {@value #PARSED_PROJECTS} projects rolled on last. The tables do not change once read, so rolls share them.
     *
     * @param asker who the reading counts for ({@link HeavyWork#keyOf}): not the project's owner, as anybody may roll
     *              on a public one
     * @param until  when who asks has waited long enough, by {@link System#nanoTime} (see {@link #until})
     * @throws ResponseStatusException 429 when too many others are being read
     */
    List<Table> models(GeneratorProject project, String asker, long until) {
        // Before the tables are read: a change that commits meanwhile makes what is read here not current.
        long count = changes.of(project.getId());
        List<Table> kept = current(project, count);
        if (kept != null) {
            return kept;
        }
        ReadingKey key = new ReadingKey(project.getId(), count);
        CompletableFuture<List<Table>> others = underWay.get(key);
        if (others != null) {
            return joined(others, until);
        }
        // Before the reading is there for others to join, or they would wait, and be refused, for this one's place.
        Processors.Held place = places.forSheet(asker, Duration.ofNanos(until - System.nanoTime()));
        if (place == null) {
            throw tooMany();
        }
        try {
            kept = current(project, count);
            if (kept != null) {
                return kept;
            }
            CompletableFuture<List<Table>> mine = new CompletableFuture<>();
            others = underWay.putIfAbsent(key, mine);
            if (others == null) {
                return read(project, asker, count, key, mine);
            }
        } finally {
            places.giveBack(place);
        }
        return joined(others, until);
    }

    /** Until when who asks now may wait for all the projects they need to be read. */
    long until() {
        return System.nanoTime() + wait.get().toNanos();
    }

    /** Reads the project's tables for {@code mine}, which others wait for, and keeps them unless they are too large. */
    private List<Table> read(GeneratorProject project, String asker, long count, ReadingKey key,
                             CompletableFuture<List<Table>> mine) {
        try {
            ReadTables read = parse(project.getId());
            Parsed made = new Parsed(count, project.getUpdatedAt(), read, ReadTables.sizeOf(read), asker);
            synchronized (parsed) {
                Parsed there = asRead(project.getId());
                if (there == null || there.changes() <= count) { // else somebody has read it as it was changed since
                    if (made.size() <= MAX_PARSED) {
                        keep(project.getId(), made);
                    } else {
                        letGo(parsed.remove(project.getId()));
                        whileUsed(project.getId(), made);
                    }
                }
            }
            mine.complete(read);
            return read;
        } catch (RuntimeException | Error e) {
            mine.completeExceptionally(e);
            throw e;
        } finally {
            underWay.remove(key);
        }
    }

    private static ResponseStatusException tooMany() {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                "Too many tables are being read; try again in a moment");
    }

    /** What another request reads, or what it failed with; not waited for longer than for a turn to read. */
    private static List<Table> joined(CompletableFuture<List<Table>> others, long until) {
        try {
            return others.get(until - System.nanoTime(), TimeUnit.NANOSECONDS);
        } catch (TimeoutException e) {
            throw tooMany();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw tooMany();
        } catch (ExecutionException e) {
            if (e.getCause() instanceof RuntimeException cause) {
                throw cause;
            }
            throw new IllegalStateException(e.getCause());
        }
    }

    /** A project as it was when it had been changed {@code changes} times. */
    private record ReadingKey(UUID projectId, long changes) {
    }

    /** The projects being read now: who asks for one of them meanwhile gets what comes of that. */
    private final Map<ReadingKey, CompletableFuture<List<Table>>> underWay = new ConcurrentHashMap<>();

    /** How long a project waits to be read: longer than others take, unless very much is asked for. */
    static final Duration LONGEST_WAIT = Duration.ofSeconds(5);
    /** The same for who has a campaign's turn, which its players wait for meanwhile. */
    static final Duration LONGEST_WAIT_WITH_TURN = Duration.ofSeconds(1);

    /** The project's tables as kept read, when it had been changed {@code count} times and is as it was then. */
    private @Nullable List<Table> current(GeneratorProject project, long count) {
        Parsed kept = asRead(project.getId());
        return kept != null && kept.changes() == count && kept.updatedAt().equals(project.getUpdatedAt())
                ? kept.models() : null;
    }

    /**
     * The tables of a project as read when it had been changed {@code changes} times and was last changed at
     * {@code updatedAt}, how large they count as, and who had them read.
     */
    private record Parsed(long changes, Instant updatedAt, List<Table> models, long size, String asker) {
    }

    static final int PARSED_PROJECTS = 50;
    /**
     * The largest project kept read, as its tables count ({@link TableSizes}): read tables take up to twelve times that
     * in memory, so larger ones are kept only as long as somebody rolls on them ({@link #large}).
     */
    static final long MAX_PARSED = 2_000_000;
    /** How large all the projects kept read may count as together: five of the largest, or many usual ones. */
    static final long MAX_PARSED_IN_ALL = 10_000_000;
    /** The projects rolled on lately, the one longest ago first. */
    private final Map<UUID, Parsed> parsed = new LinkedHashMap<>(16, 0.75f, true);
    private long parsedSize;

    /**
     * Keeps the project. When there are too many then, or too much of them, those rolled on longest ago are let go of,
     * of whoever had the most read: who rolls on many projects pushes out their own, not those of others.
     */
    private void keep(UUID projectId, Parsed made) {
        parsedSize += made.size();
        letGo(parsed.put(projectId, made));
        large.remove(projectId);
        while (parsed.size() > PARSED_PROJECTS || parsedSize > MAX_PARSED_IN_ALL) {
            UUID gone = eldestOfWhoHasMost(parsed.size() > PARSED_PROJECTS ? _ -> 1 : Parsed::size);
            Parsed let = parsed.remove(gone);
            letGo(let);
            whileUsed(gone, let);
        }
    }

    private UUID eldestOfWhoHasMost(ToLongFunction<Parsed> counted) {
        Map<String, Long> had = new HashMap<>();
        parsed.values().forEach(one -> had.merge(one.asker(), counted.applyAsLong(one), Long::sum));
        long most = Collections.max(had.values());
        return parsed.entrySet().stream().filter(one -> had.get(one.getValue().asker()) == most).findFirst()
                .orElseThrow().getKey();
    }

    private void letGo(@Nullable Parsed before) {
        parsedSize -= before == null ? 0 : before.size();
    }

    /** Has the project shared by those who roll on it at the same time, and no longer. */
    private void whileUsed(UUID projectId, Parsed made) {
        large.values().removeIf(before -> before.models().refersTo(null));
        large.put(projectId, new Large(made.changes(), made.updatedAt(), new WeakReference<>(made.models())));
    }

    /** As {@link Parsed}, its tables there only as long as somebody uses the list. */
    private record Large(long changes, Instant updatedAt, WeakReference<List<Table>> models) {
    }

    /** The projects too large to be kept, or kept no longer, shared by those who roll on them at the same time. */
    private final Map<UUID, Large> large = new HashMap<>();

    /** The project's tables as last read, current or not; null when they are not kept. */
    private @Nullable Parsed asRead(UUID projectId) {
        synchronized (parsed) {
            Parsed kept = parsed.get(projectId);
            Large used = kept == null ? large.get(projectId) : null;
            List<Table> models = used == null ? null : used.models().get();
            return models == null ? kept : new Parsed(used.changes(), used.updatedAt(), models, 0, "");
        }
    }

    /** Reads the project's tables. */
    private @NonNull ReadTables parse(UUID projectId) {
        List<Table> models = new ArrayList<>();
        List<GeneratorTableRepository.Stored> texts = stored.apply(projectId);
        long size = texts.stream().mapToLong(GeneratorTableRepository.Stored::size).sum();
        refuseTooLarge.accept(size); // though it was looked at before: it may have grown while this waited
        for (GeneratorTableRepository.Stored table : texts) {
            if (table.problem() != null) {
                continue; // still to be fixed; rolling it says so
            }
            try {
                models.add(read.apply(table).toModel());
            } catch (IllegalArgumentException e) {
                throw Errors.badRequest("Table %s: %s".formatted(table.name(), e.getMessage()));
            } catch (RuntimeException e) {
                // Saved before a check that now refuses it (a null in a list, say): the table is at fault, not the
                // server, and saving it again says what is wrong.
                throw Errors.badRequest("Table %s cannot be read; open it and save it to see what is wrong"
                        .formatted(table.name()));
            }
        }
        return new ReadTables(models, size);
    }
}
