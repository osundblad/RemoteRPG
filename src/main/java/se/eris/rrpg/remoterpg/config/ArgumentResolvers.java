package se.eris.rrpg.remoterpg.config;

import java.util.ArrayList;
import java.util.List;

/**
 * Puts the resolver of the campaign login's parameters first. Spring MVC and Spring's STOMP handlers each have a
 * resolver of their own for parameters of a {@link java.security.Principal} type, which comes before those an
 * application adds; it would take a {@code ParticipantPrincipal} parameter too, and give it the request's or the
 * connection's Spring Security authentication, which is not one.
 */
final class ArgumentResolvers {

    private ArgumentResolvers() {
    }

    /** The resolvers with those of the type first, the others after them in the order they had. */
    static <T> List<T> first(List<T> resolvers, Class<?> type) {
        List<T> ordered = new ArrayList<>(resolvers.stream().filter(type::isInstance).toList());
        resolvers.stream().filter(resolver -> !type.isInstance(resolver)).forEach(ordered::add);
        return ordered;
    }
}
