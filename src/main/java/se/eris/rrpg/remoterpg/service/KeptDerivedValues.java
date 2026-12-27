package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;

import java.time.Duration;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

/**
 * The derived values worked out lately, kept by all they are made of: the formulas, what the sheet has for them to
 * read, and the tables projects with how many times each was changed ({@link TableProjectChanges}). As they roll no
 * dice, the same always gives the same, so nothing has to be told when a sheet, a rule or a table changes: that asks for
 * something else, and what nobody asks for any more is forgotten.
 * <p>
 * Those not kept are worked out in one of a few places, shared by those the work counts for ({@link SharedPlaces}), so
 * that sheets whose values take long leave processors for everybody else. A group that opens its campaign at once asks
 * for the same sheets: whoever waited for a place finds what the others worked out meanwhile.
 */
final class KeptDerivedValues {

    /** How many characters what is kept has at most together, with what it is kept by. */
    static final long MAX_CHARS = 10_000_000;

    /**
     * All that a sheet's derived values are made of.
     *
     * @param variables the sheet's stats and attributes by the names the formulas read them by
     * @param projects  the tables projects in the campaign's order
     * @param changes   how many times each of them had been changed, taken before its tables were read
     */
    record Key(List<DerivedValue> derived, Map<String, Object> variables, List<UUID> projects, List<Long> changes) {

        private long length() {
            long length = 100;
            for (DerivedValue d : derived) {
                length += 50L + d.name().length() + d.formula().length();
            }
            for (Map.Entry<String, Object> variable : variables.entrySet()) {
                length += 50L + variable.getKey().length()
                        + (variable.getValue() instanceof String text ? text.length() : 8);
            }
            return length;
        }
    }

    /** Values as worked out; {@code settled} when they would come out the same if they were worked out again. */
    record Worked(List<CharacterSheetDto.Value> values, boolean settled) {
    }

    private record Kept(List<CharacterSheetDto.Value> values, long length) {
    }

    private final long maxChars;
    private final SharedPlaces<String> places;
    /** The values asked for last, those asked for longest ago first. */
    private final Map<Key, Kept> kept = new LinkedHashMap<>(16, 0.75f, true);
    private long chars;

    KeptDerivedValues() {
        this(MAX_CHARS, HeavyWork.IN_ALL, HeavyWork.IN_ALL / 2);
    }

    /** With so many characters, and so many places in all and for each. */
    KeptDerivedValues(long maxChars, int inAll, int each) {
        this.maxChars = maxChars;
        this.places = new SharedPlaces<>(inAll, each);
    }

    /**
     * The values kept for {@code key}, else those {@code work} gives, worked out in a place; null when none came within
     * {@code most}.
     *
     * @param asker  who the work counts for (see {@link HeavyWork#keyOf})
     * @param waited told when a place has been waited for, whether or not it came
     */
    @Nullable List<CharacterSheetDto.Value> of(Key key, String asker, Duration most, Runnable waited,
                                               Supplier<Worked> work) {
        List<CharacterSheetDto.Value> found = find(key);
        if (found != null) {
            return found;
        }
        SharedPlaces.Place place = places.takeWithin(asker, most);
        waited.run();
        if (place == null) {
            return find(key);
        }
        try {
            found = find(key); // worked out by another meanwhile
            if (found != null) {
                return found;
            }
            Worked worked = work.get();
            if (worked.settled()) {
                keep(key, worked.values());
            }
            return worked.values();
        } finally {
            places.giveBack(place);
        }
    }

    private @Nullable List<CharacterSheetDto.Value> find(Key key) {
        synchronized (kept) {
            Kept found = kept.get(key);
            return found == null ? null : found.values();
        }
    }

    private void keep(Key key, List<CharacterSheetDto.Value> values) {
        long length = key.length();
        for (CharacterSheetDto.Value value : values) {
            length += 50L + (value.value() == null ? 0 : value.value().length())
                    + (value.error() == null ? 0 : value.error().length());
        }
        synchronized (kept) {
            Kept before = kept.put(key, new Kept(List.copyOf(values), length));
            chars += length - (before == null ? 0 : before.length());
            Iterator<Kept> eldest = kept.values().iterator();
            while (chars > maxChars) {
                chars -= eldest.next().length();
                eldest.remove();
            }
        }
    }

    /** How many sheets' values are kept. */
    int size() {
        synchronized (kept) {
            return kept.size();
        }
    }

    /** How many wait for a place. */
    int waiting() {
        return places.waiting();
    }
}
