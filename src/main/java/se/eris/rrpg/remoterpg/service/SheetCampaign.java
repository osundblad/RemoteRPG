package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.SheetField;
import se.eris.rrpg.remoterpg.domain.HitLocation;
import se.eris.rrpg.remoterpg.domain.HitLocationTable;
import se.eris.rrpg.remoterpg.generator.engine.RollBudget;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.BiFunction;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.stream.Collectors;

import static se.eris.rrpg.remoterpg.service.SheetImporter.key;

/**
 * What a campaign's character sheets are read against: its rules, its stats in order and its hit location tables. A
 * command loads it once (see {@link SheetCampaigns}), however many sheets it reads or writes, and the derived values of
 * all those sheets share one time limit ({@link #derivedBudget}) and the tables they roll on, read once
 * ({@link #derivedTables}), so that a command that works out every sheet of a campaign holds the campaign's turn no
 * longer than one sheet may.
 */
record SheetCampaign(GameSession session, List<CampaignStat> stats, Tables tables, DerivedBudget derived) {

    /** With a time limit for derived values of its own. */
    SheetCampaign(GameSession session, List<CampaignStat> stats, Tables tables) {
        this(session, stats, tables, new DerivedBudget());
    }

    /** Who the reading of tables for the campaign counts for. */
    String asker() {
        return HeavyWork.keyOf(session.getId(), session.getOwnerUserId());
    }

    /** What every derived value worked out against this campaign shares (see {@link DerivedValues#budget}). */
    RollBudget.Output derivedBudget() {
        return derived.output();
    }

    /**
     * The tables the derived values roll on: as {@code read} gives them when first asked for, then the same for every
     * sheet worked out against this campaign, and so is a failure to read them. A large tables project is not kept read
     * between commands (see {@code ParsedTables}), and reading it again for each sheet would take far longer than the
     * time limit.
     */
    Supplier<List<Table>> derivedTables(Supplier<List<Table>> read) {
        return () -> derived.tables(read);
    }

    /**
     * How many times each tables project had been changed when this was first asked for, as {@code read} gives it:
     * before the tables are read, and the same for every sheet, as the tables are.
     */
    List<Long> derivedChanges(Supplier<List<Long>> read) {
        return derived.changes(read);
    }

    /**
     * What {@code work} gives, called with how long it may wait for a place: what is left of {@code most}, which all
     * that wait for this campaign have together. {@code work} tells with the {@link Runnable} when it has waited, and
     * the time until then does not count against the time limit.
     */
    <T extends @Nullable Object> T waiting(Duration most, BiFunction<Duration, Runnable, T> work) {
        return derived.waiting(most, work);
    }

    /**
     * The time limit of the derived values, which starts once the first of them is worked out, and the tables they
     * roll on, read once the first of them rolls one.
     */
    static final class DerivedBudget {

        private RollBudget.Output output;
        /** How long was waited for places, in nanoseconds. */
        private long waited;
        private List<Long> changes;
        private List<Table> tables;
        /** Why the tables could not be read, given again to every sheet that asks for them. */
        private RuntimeException unreadable;

        DerivedBudget() {
        }

        /** With this budget from the start (another time limit or clock), for tests. */
        DerivedBudget(RollBudget.Output output) {
            this.output = output;
        }

        RollBudget.Output output() {
            if (output == null) {
                output = new RollBudget.Output(DerivedValues.MAX_DURATION, () -> System.nanoTime() - waited);
            }
            return output;
        }

        List<Long> changes(Supplier<List<Long>> read) {
            if (changes == null) {
                changes = List.copyOf(read.get());
            }
            return changes;
        }

        <T extends @Nullable Object> T waiting(Duration most, BiFunction<Duration, Runnable, T> work) {
            long from = System.nanoTime();
            return work.apply(Duration.ofNanos(Math.max(0, most.toNanos() - waited)),
                    () -> waited += System.nanoTime() - from);
        }

        List<Table> tables(Supplier<List<Table>> read) {
            if (unreadable != null) {
                throw unreadable;
            }
            if (tables == null) {
                try {
                    tables = read.get();
                } catch (RuntimeException e) {
                    unreadable = e;
                    throw e;
                }
            }
            return tables;
        }
    }

    CampaignRules rules() {
        return session.getRules();
    }

    /** The campaign's attributes, which a sheet's values are kept against. */
    List<SheetField> fields() {
        return session.getRules().fields();
    }

    /** The campaign's hit location tables in order, and the locations of each in order. */
    record Tables(List<HitLocationTable> list, Map<UUID, List<HitLocation>> locations) {

        /** The table a sheet uses: the one it names, else the first; null when the campaign has none. */
        HitLocationTable of(@Nullable CharacterSheet sheet) {
            UUID id = sheet == null ? null : sheet.getHitLocationTableId();
            return list.stream().filter(t -> t.getId().equals(id)).findFirst()
                    .orElse(list.isEmpty() ? null : list.getFirst());
        }

        /** The table with this name, ignoring case; null when there is none. */
        @Nullable HitLocationTable named(@Nullable String name) {
            return name == null ? null
                    : list.stream().filter(t -> key(t.getName()).equals(key(name))).findFirst().orElse(null);
        }

        List<HitLocation> locationsOf(@Nullable HitLocationTable table) {
            return table == null ? List.of() : locations.getOrDefault(table.getId(), List.of());
        }

        @NonNull LocationKeys keys(HitLocationTable table) {
            List<HitLocation> all = locationsOf(table);
            return new LocationKeys(
                    all.stream().collect(Collectors.toMap(HitLocation::getNumber, Function.identity())),
                    all.stream().collect(Collectors.toMap(l -> key(l.getName()), Function.identity(), (a, _) -> a)));
        }
    }

    /** A table's hit locations by number, and by name (ignoring case) for files from before they had numbers. */
    record LocationKeys(Map<Integer, HitLocation> byNumber, Map<String, HitLocation> byName) {

        /**
         * The location a sheet's key refers to: a number, e.g. "3"; or, in a file from before locations had numbers, a
         * name. Null when the campaign has no such location.
         */
        HitLocation find(@Nullable String fileKey) {
            String trimmed = fileKey == null ? "" : fileKey.trim();
            if (trimmed.matches("\\d{1,9}")) {
                return byNumber.get(Integer.parseInt(trimmed));
            }
            // TODO: remove matching hit locations by name once the files from before location numbers are converted.
            return byName.get(key(trimmed));
        }
    }
}
