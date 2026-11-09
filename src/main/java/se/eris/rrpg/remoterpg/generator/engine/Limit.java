package se.eris.rrpg.remoterpg.generator.engine;

/** At most {@code limit} results counting toward {@code key} in one roll. */
public record Limit(String key, int limit) {

    public static Limit of(String key, int limit) {
        return new Limit(key, limit);
    }
}
