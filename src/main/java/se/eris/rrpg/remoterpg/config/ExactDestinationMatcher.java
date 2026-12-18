package se.eris.rrpg.remoterpg.config;

import org.jspecify.annotations.NonNull;
import org.springframework.util.PathMatcher;

import java.util.Comparator;
import java.util.Map;

/**
 * The broker's matcher of destinations, by their exact names: a subscription is to the one destination it names, and
 * a message reaches the subscriptions to its own destination only. The app subscribes to no patterns of destinations,
 * so it needs none of the wildcards and variables of Spring's default
 * ({@link org.springframework.util.AntPathMatcher}). {@link se.eris.rrpg.remoterpg.ws.InboundGuard} lets through only
 * the destinations the app uses, by their exact names; the broker takes each name as it stands, never as a pattern.
 * <p>
 * It is the broker's only: the handlers' mappings ({@code @MessageMapping} with an id in braces) keep Spring's matcher.
 */
final class ExactDestinationMatcher implements PathMatcher {

    /** No destination is a pattern: each names itself only. */
    @Override
    public boolean isPattern(String path) {
        return false;
    }

    @Override
    public boolean match(String pattern, String path) {
        return pattern.equals(path);
    }

    @Override
    public boolean matchStart(String pattern, String path) {
        return pattern.equals(path);
    }

    /** Nothing of the path is left beyond what the destination names. */
    @Override
    public @NonNull String extractPathWithinPattern(String pattern, String path) {
        return "";
    }

    /** A destination has no variables. */
    @Override
    public @NonNull Map<String, String> extractUriTemplateVariables(String pattern, String path) {
        return Map.of();
    }

    /** All destinations are as specific as each other: each names one. */
    @Override
    @NonNull
    public Comparator<String> getPatternComparator(String path) {
        return (_, _) -> 0;
    }

    /** The broker combines no destinations, and two destinations make no third. */
    @Override
    @NonNull
    public String combine(String pattern1, String pattern2) {
        throw new UnsupportedOperationException("Destinations are matched as they are, not combined");
    }
}
