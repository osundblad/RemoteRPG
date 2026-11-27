package se.eris.rrpg.remoterpg.service;

/** Searching with SQL's {@code like}: what someone types is looked for as it is. */
final class LikePatterns {

    private LikePatterns() {
    }

    /**
     * The text with {@code %} and {@code _} meaning themselves, not "anything", for a {@code like} with
     * {@code escape '\'}: a backslash escapes them, and itself.
     */
    static String escape(String text) {
        return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }
}
