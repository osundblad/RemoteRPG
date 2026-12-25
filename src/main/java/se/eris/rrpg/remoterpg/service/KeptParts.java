package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;

import java.util.Arrays;
import java.util.function.Consumer;

/**
 * Puts a file together of the parts of another that are kept. The file is gone through twice, first to find how long
 * the result is, so that no more is held in memory than the file and what is kept of it.
 */
final class KeptParts {

    private final byte[] data;
    /** Where the parts are copied to; null while their length is found. */
    private final byte @Nullable [] kept;
    private int length;
    private boolean changed;

    private KeptParts(byte[] data, byte @Nullable [] kept) {
        this.data = data;
        this.kept = kept;
    }

    /** What {@code walk} keeps of the file, which it goes through from its start; the file itself when that is all. */
    static byte[] of(byte[] data, Consumer<KeptParts> walk) {
        KeptParts first = new KeptParts(data, null);
        walk.accept(first);
        if (!first.changed && first.length == data.length) {
            return data;
        }
        byte[] kept = new byte[first.length];
        walk.accept(new KeptParts(data, kept));
        return kept;
    }

    /** Keeps these bytes of the file, which come after those kept before. */
    void keep(int from, int until) {
        if (kept != null) {
            System.arraycopy(data, from, kept, length, until - from);
        }
        length += until - from;
    }

    /** Keeps the bytes from here on in their new form, which may be empty or the same. */
    void keepAs(int from, int until, byte[] form) {
        if (Arrays.equals(data, from, until, form, 0, form.length)) {
            keep(from, until);
        } else {
            add(form);
        }
    }

    /** Adds bytes that are not the file's. */
    void add(byte[] bytes) {
        changed = true;
        if (kept != null) {
            System.arraycopy(bytes, 0, kept, length, bytes.length);
        }
        length += bytes.length;
    }

    /** Writes bytes over those kept before that are as far from the start in the file and in what is kept. */
    void set(int at, byte[] bytes) {
        changed |= !Arrays.equals(data, at, at + bytes.length, bytes, 0, bytes.length);
        if (kept != null) {
            System.arraycopy(bytes, 0, kept, at, bytes.length);
        }
    }
}
