package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.Resource;
import se.eris.rrpg.remoterpg.domain.ResourceValue;
import se.eris.rrpg.remoterpg.domain.Rest;
import se.eris.rrpg.remoterpg.dto.ResourceDto;
import se.eris.rrpg.remoterpg.generator.VariableContext;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;

/**
 * The campaign's {@link Resource}s on its sheets: which a character has, how much of each, and up to how much; and the
 * checks of the resources and {@link Rest}s the GM saves.
 *
 * <p>A maximum worked out from a formula reads the sheet's stats (as it shows them now, with temporary changes and the
 * gear that is on) and attributes, and neither rolls dice nor tables, so that it can be worked out wherever the sheet
 * is shown, also on the tokens everybody sees.
 */
public final class SheetResources {

    public static final int MAX_RESOURCES = 20;
    public static final int MAX_NAME = 40;
    public static final int MAX_RESTS = 5;
    public static final int MAX_REST_NAME = 30;
    public static final int MAX_FORMULA = 200;

    private SheetResources() {
    }

    // ---- on a sheet ----

    /**
     * The resources a character has, in the campaign's order, with how much of each: those for its kind (a PC when
     * {@code pc}), and of those whose maximum is each character's own, only the ones its sheet has a maximum for.
     *
     * @param sheet the character's sheet, or null when it has none (it has what each resource starts with)
     */
    public static List<ResourceDto> of(CampaignRules rules, List<CampaignStat> stats, CharacterSheet sheet,
                                       boolean pc) {
        return of(rules, stats, sheet, pc, false);
    }

    /** The resources of {@link #of} that everybody sees ({@link Resource#everyone()}), for a PC only; none for an NPC. */
    public static List<ResourceDto> shared(CampaignRules rules, List<CampaignStat> stats, CharacterSheet sheet,
                                           boolean pc) {
        return pc ? of(rules, stats, sheet, true, true) : List.of();
    }

    private static List<ResourceDto> of(CampaignRules rules, List<CampaignStat> stats, @Nullable CharacterSheet sheet,
                                        boolean pc, boolean sharedOnly) {
        List<ResourceDto> shown = new ArrayList<>();
        Supplier<VariableContext> variables = memoized(() -> sheet == null ? VariableContext.newInstance()
                : DerivedValues.variables(stats, rules.fields(), sheet));
        for (Resource resource : rules.resources()) {
            if ((sharedOnly && !resource.everyone()) || !has(resource, sheet, pc)) {
                continue;
            }
            Max max = maxOf(resource, sheet, variables);
            shown.add(new ResourceDto(resource.id(), resource.name(), currentOf(resource, sheet, max.value()),
                    max.value(), max.error()));
        }
        return shown;
    }

    /** Whether a character (a PC when {@code pc}) with this sheet (null: none) has the resource. */
    static boolean has(Resource resource, CharacterSheet sheet, boolean pc) {
        return resource.isFor(pc) && (!resource.ownMax() || ownMax(resource, sheet) != null);
    }

    /** A worked-out maximum: the value, or null with the {@code error} why (null too for none, without an error). */
    record Max(Integer value, String error) {
    }

    /** The resource's maximum for the sheet (null: none); a formula's {@code variables} are asked for when needed. */
    static @NonNull Max maxOf(Resource resource, CharacterSheet sheet, Supplier<VariableContext> variables) {
        if (resource.ownMax()) {
            return new Max(ownMax(resource, sheet), null);
        }
        if (resource.formula() == null) {
            return new Max(resource.max(), null);
        }
        try {
            return new Max(number(DerivedValues.evaluate(resource.formula(), variables.get())), null);
        } catch (IllegalArgumentException | IllegalStateException e) {
            return new Max(null, e.getMessage());
        }
    }

    /** How much of the resource the sheet has: as kept, else what it starts with. */
    static int currentOf(Resource resource, @Nullable CharacterSheet sheet, Integer max) {
        ResourceValue value = sheet == null ? null : sheet.getData().resources().get(resource.id());
        return value != null && value.current() != null ? value.current() : startOf(resource, max);
    }

    /** What the resource starts with, and what the rest that brings it back leaves: full, or empty when it counts up. */
    static int startOf(Resource resource, @Nullable Integer max) {
        return resource.restEmpties() || max == null ? 0 : max;
    }

    private static @Nullable Integer ownMax(Resource resource, @Nullable CharacterSheet sheet) {
        ResourceValue value = sheet == null ? null : sheet.getData().resources().get(resource.id());
        return value == null ? null : value.max();
    }

    /** A formula's result as a whole number from 0 to {@link Resource#MOST}, rounded down. */
    private static int number(String result) {
        double value;
        try {
            value = Double.parseDouble(result.strip());
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("The maximum is not a number: " + result, e);
        }
        return (int) Math.max(0, Math.min(Resource.MOST, Math.floor(value)));
    }

    private static <T> @NonNull Supplier<T> memoized(Supplier<T> supplier) {
        return new Supplier<>() {
            private T value;

            @Override
            public T get() {
                if (value == null) {
                    value = supplier.get();
                }
                return value;
            }
        };
    }

    // ---- the GM's checks ----

    /**
     * The campaign's rests as the GM wrote them, checked: at least one, each with a name of its own.
     *
     * @throws IllegalArgumentException with what is wrong
     */
    public static List<Rest> checkedRests(@Nullable List<Rest> rests) {
        if (rests == null || rests.isEmpty()) {
            return Rest.DEFAULT;
        }
        if (rests.size() > MAX_RESTS) {
            throw new IllegalArgumentException("A campaign can have at most " + MAX_RESTS + " rests");
        }
        Set<String> names = new HashSet<>();
        List<Rest> checked = new ArrayList<>();
        for (Rest rest : rests) {
            if (rest == null || rest.name().isEmpty()) {
                throw new IllegalArgumentException("Every rest needs a name");
            }
            if (rest.name().length() > MAX_REST_NAME) {
                throw new IllegalArgumentException("Rest names can be at most " + MAX_REST_NAME + " characters");
            }
            if (!names.add(rest.name().toLowerCase(Locale.ROOT))) {
                throw new IllegalArgumentException("There are two rests called " + rest.name());
            }
            checked.add(rest);
        }
        return List.copyOf(checked);
    }

    /**
     * The campaign's resources as the GM wrote them, checked against its (checked) rests and what a maximum's formula
     * may read ({@code readable}: its stats' abbreviations and its attributes' keys): names trimmed and each of its
     * own, each rest named as the campaign writes it, and an id for each new one.
     *
     * @throws IllegalArgumentException with what is wrong
     */
    public static @NonNull List<Resource> checked(@Nullable List<Resource> resources, List<Rest> rests,
                                                  Set<String> readable) {
        if (resources == null || resources.isEmpty()) {
            return List.of();
        }
        if (resources.size() > MAX_RESOURCES) {
            throw new IllegalArgumentException("A campaign can have at most " + MAX_RESOURCES + " resources");
        }
        Map<String, String> restNames = new HashMap<>();
        rests.forEach(r -> restNames.put(r.name().toLowerCase(Locale.ROOT), r.name()));
        Set<String> names = new HashSet<>();
        Set<UUID> ids = new HashSet<>();
        List<Resource> checked = new ArrayList<>();
        for (Resource resource : resources) {
            if (resource == null || resource.name() == null || resource.name().isBlank()) {
                throw new IllegalArgumentException("Every resource needs a name");
            }
            String name = resource.name().strip();
            if (name.length() > MAX_NAME) {
                throw new IllegalArgumentException("Resource names can be at most " + MAX_NAME + " characters");
            }
            if (!names.add(name.toLowerCase(Locale.ROOT))) {
                throw new IllegalArgumentException("There are two resources called " + name);
            }
            UUID id = resource.id() == null || !ids.add(resource.id()) ? UUID.randomUUID() : resource.id();
            ids.add(id);
            int kinds = (resource.max() != null ? 1 : 0) + (resource.formula() != null ? 1 : 0)
                    + (resource.ownMax() ? 1 : 0);
            if (kinds > 1) {
                throw new IllegalArgumentException(name + ": a maximum is a number, a formula or each character's own");
            }
            if (resource.max() != null && (resource.max() < 0 || resource.max() > Resource.MOST)) {
                throw new IllegalArgumentException(name + ": the maximum is a number from 0 to " + Resource.MOST);
            }
            if (resource.formula() != null) {
                checkFormula(name, resource.formula(), readable);
            }
            String rest = null;
            if (resource.rest() != null) {
                rest = restNames.get(resource.rest().toLowerCase(Locale.ROOT));
                if (rest == null) {
                    throw new IllegalArgumentException("%s: the campaign has no rest called %s"
                            .formatted(name, resource.rest()));
                }
            }
            checked.add(new Resource(id, name, resource.max(), resource.formula(), resource.ownMax(),
                    resource.pcsOnly(), rest, resource.restEmpties(), resource.everyone()));
        }
        return List.copyOf(checked);
    }

    /** A maximum's formula: short, reading only stats and attributes the campaign has, rolling nothing, a number. */
    private static void checkFormula(String name, String formula, Set<String> readable) {
        if (formula.length() > MAX_FORMULA) {
            throw new IllegalArgumentException(name + ": the formula can be at most " + MAX_FORMULA + " characters");
        }
        if (formula.contains("$[")) {
            throw new IllegalArgumentException(name + ": a maximum cannot roll on tables");
        }
        // the derived values' checks: what it reads is there, and it rolls no dice
        DerivedValues.validate(List.of(new DerivedValue(name, "none", formula)), readable, null);
        String sample = DerivedValues.sampleValue(formula);
        try {
            Double.parseDouble(sample.strip());
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException(name + ": the maximum must be a number, not " + sample, e);
        }
    }

    /** The resource of the campaign with this id. */
    static Optional<Resource> find(CampaignRules rules, UUID id) {
        return rules.resources().stream().filter(r -> r.id().equals(id)).findFirst();
    }

    /** The resource of the campaign with this name, ignoring case. */
    static Optional<Resource> named(CampaignRules rules, String name) {
        return rules.resources().stream().filter(r -> r.name().equalsIgnoreCase(name.strip())).findFirst();
    }
}
