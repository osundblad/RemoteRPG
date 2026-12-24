package se.eris.rrpg.remoterpg.config;

import org.jspecify.annotations.Nullable;
import org.springframework.core.io.Resource;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The ETag of a file of the app: a hash of what it holds, so a browser that asks whether its copy still stands is
 * answered by the content alone. The file's date cannot tell: every file in the jar has the same one (the build pins
 * it, to be reproducible), so by its date a file that a deploy changed would pass as unchanged for good.
 * <p>
 * A file is hashed once, and again only when its length or date changes (in the jar they never do; in a folder of
 * classes they may). Only files that exist come here, and the tags kept are bounded besides ({@link #MOST}).
 */
final class ContentEtags {

    /** The most tags kept: far more than the app has files. Past it they are forgotten, and worked out again. */
    static final int MOST = 2_000;

    /** How much of the hash makes the tag, in bytes: enough that two versions of a file never share one. */
    private static final int TAG_BYTES = 16;

    private final Map<String, String> tags = new ConcurrentHashMap<>();

    /** The file's ETag, in its quotes; null for a file that cannot be read, which then gets none. */
    @Nullable String of(Resource file) {
        try {
            String key = file.getURL() + "|" + file.contentLength() + "|" + file.lastModified();
            String known = tags.get(key);
            if (known != null) {
                return known;
            }
            String tag = "\"" + hash(file) + "\"";
            if (tags.size() >= MOST) {
                tags.clear();
            }
            tags.put(key, tag);
            return tag;
        } catch (IOException e) {
            return null;
        }
    }

    /** How many tags are kept: for the tests. */
    int kept() {
        return tags.size();
    }

    private static String hash(Resource file) throws IOException {
        MessageDigest digest = sha256();
        try (InputStream in = new DigestInputStream(file.getInputStream(), digest)) {
            in.transferTo(OutputStream.nullOutputStream());
        }
        return HexFormat.of().formatHex(digest.digest(), 0, TAG_BYTES);
    }

    private static MessageDigest sha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("Every Java has SHA-256", e);
        }
    }
}
