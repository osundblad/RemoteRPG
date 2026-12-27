package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;

import java.nio.ByteBuffer;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.function.Supplier;

/**
 * The derived values worked out lately, kept by all they are made of: the formulas, what the sheet has for them to
 * read, and the tables projects with how many times each was changed ({@link TableProjectChanges}). As they roll no
 * dice, the same always gives the same, so nothing has to be told when a sheet, a rule or a table changes: that asks
 * for something else, and what nobody asks for any more is forgotten.
 * <p>
 * Those not kept are worked out in one of a few places, shared by those the work counts for ({@link SharedPlaces}), so
 * that sheets whose values take long leave processors for everybody else. A group that opens its campaign at once asks
 * for the same sheets: whoever waited for a place finds what the others worked out meanwhile.
 * <p>
 * What is kept is kept for each of those apart, up to a share, so that nobody's sheets push out everybody else's.
 */
final class KeptDerivedValues {

    /** How many characters the values kept have at most together, and how many of them one may have. */
    static final long MAX_CHARS = 20_000_000;
    static final long MAX_CHARS_EACH = 1_000_000;
    /** How many sheets' values one may have kept. */
    static final int MAX_EACH = 2_000;

    /**
     * What stands for all that a sheet's derived values are made of. A digest of it, so that it is short however long
     * that is, and nobody can choose what a sheet holds so that looking its values up takes long for everybody.
     */
    record Key(String digest) {

        /**
         * @param variables the sheet's stats and attributes by the names the formulas read them by
         * @param projects  the tables projects in the campaign's order
         * @param changes   how many times each of them had been changed, taken before its tables were read
         */
        static @NonNull Key of(List<DerivedValue> derived, Map<String, Object> variables, List<UUID> projects,
                               List<Long> changes) {
            MessageDigest digest = sha256();
            add(digest, derived.size());
            for (DerivedValue d : derived) {
                add(digest, d.name());
                add(digest, d.section());
                add(digest, d.formula());
            }
            add(digest, variables.size());
            new TreeMap<>(variables).forEach((name, value) -> {
                add(digest, name);
                add(digest, value instanceof Double ? 1 : value == null ? 2 : 3); // a number is not its text
                add(digest, String.valueOf(value));
            });
            add(digest, projects.size());
            projects.forEach(project -> add(digest, project.toString()));
            changes.forEach(count -> add(digest, count));
            return new Key(HexFormat.of().formatHex(digest.digest()));
        }

        /** With its length first, so that no two lists of texts are the same one after the other. */
        private static void add(MessageDigest digest, String text) {
            add(digest, text.length());
            ByteBuffer chars = ByteBuffer.allocate(text.length() * Character.BYTES);
            chars.asCharBuffer().put(text); // as they are, also half a character
            digest.update(chars.array());
        }

        private static void add(MessageDigest digest, long number) {
            digest.update(ByteBuffer.allocate(Long.BYTES).putLong(number).array());
        }

        private static MessageDigest sha256() {
            try {
                return MessageDigest.getInstance("SHA-256");
            } catch (NoSuchAlgorithmException e) {
                throw new IllegalStateException(e); // every Java has it
            }
        }
    }

    /** Told when somebody has to wait for a place, and when the wait is over, whether or not one came. */
    interface Wait {

        void begins();

        void ends();
    }

    /** Values as worked out; {@code settled} when they would come out the same if they were worked out again. */
    record Worked(List<CharacterSheetDto.Value> values, boolean settled) {
    }

    private record Kept(List<CharacterSheetDto.Value> values, long length) {
    }

    /** What is kept for one of those the work counts for: the values asked for last, the oldest first. */
    private static final class Share {
        private final Map<Key, Kept> kept = new LinkedHashMap<>(16, 0.75f, true);
        private long chars;
    }

    private final long maxChars;
    private final long maxCharsEach;
    private final int maxEach;
    private final SharedPlaces<String> places;
    /** By who the work counts for, those who asked longest ago first. */
    private final Map<String, Share> shares = new LinkedHashMap<>(16, 0.75f, true);
    private long chars;

    KeptDerivedValues() {
        this(MAX_CHARS, MAX_CHARS_EACH, MAX_EACH, HeavyWork.IN_ALL, HeavyWork.IN_ALL / 2);
    }

    /** With so many characters in all and for each, so many sheets for each, and so many places in all and for each. */
    KeptDerivedValues(long maxChars, long maxCharsEach, int maxEach, int inAll, int each) {
        this.maxChars = maxChars;
        this.maxCharsEach = maxCharsEach;
        this.maxEach = maxEach;
        this.places = new SharedPlaces<>(inAll, each);
    }

    /**
     * The values kept for {@code key}, else those {@code work} gives, worked out in a place; null when none came within
     * {@code most}.
     *
     * @param asker  who the work counts for (see {@link HeavyWork#keyOf})
     * @param wait  told when a place is waited for
     */
    @Nullable List<CharacterSheetDto.Value> of(Key key, String asker, Duration most, Wait wait,
                                               Supplier<Worked> work) {
        List<CharacterSheetDto.Value> found = find(key, asker);
        if (found != null) {
            return found;
        }
        SharedPlaces.Place place = places.takeWithin(asker, Duration.ZERO);
        if (place == null) {
            wait.begins();
            try {
                place = places.takeWithin(asker, most);
            } finally {
                wait.ends();
            }
        }
        if (place == null) {
            return find(key, asker);
        }
        try {
            found = find(key, asker); // worked out by another meanwhile
            if (found != null) {
                return found;
            }
            Worked worked = work.get();
            if (worked.settled()) {
                keep(key, asker, worked.values());
            }
            return worked.values();
        } finally {
            places.giveBack(place);
        }
    }

    /** The values kept for {@code key}; null when there are none. */
    @Nullable List<CharacterSheetDto.Value> find(Key key, String asker) {
        synchronized (shares) {
            Share share = shares.get(asker);
            Kept found = share == null ? null : share.kept.get(key);
            return found == null ? null : found.values();
        }
    }

    private void keep(Key key, String asker, List<CharacterSheetDto.Value> values) {
        long length = 200; // the key, and what holds it
        for (CharacterSheetDto.Value value : values) {
            length += 50L + value.name().length() + (value.value() == null ? 0 : value.value().length())
                    + (value.error() == null ? 0 : value.error().length());
        }
        Kept made = new Kept(List.copyOf(values), length);
        synchronized (shares) {
            Share share = shares.computeIfAbsent(asker, _ -> new Share());
            Kept before = share.kept.put(key, made);
            long more = length - (before == null ? 0 : before.length());
            share.chars += more;
            chars += more;
            Iterator<Kept> eldest = share.kept.values().iterator();
            while (share.chars > maxCharsEach || share.kept.size() > maxEach) {
                long less = eldest.next().length();
                share.chars -= less;
                chars -= less;
                eldest.remove();
            }
            Iterator<Share> others = shares.values().iterator();
            while (chars > maxChars) {
                chars -= others.next().chars;
                others.remove();
            }
        }
    }

    /** How many sheets' values are kept. */
    int size() {
        synchronized (shares) {
            return shares.values().stream().mapToInt(share -> share.kept.size()).sum();
        }
    }

    /** How many wait for a place. */
    int waiting() {
        return places.waiting();
    }
}
