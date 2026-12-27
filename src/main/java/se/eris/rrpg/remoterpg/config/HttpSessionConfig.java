package se.eris.rrpg.remoterpg.config;

import org.jspecify.annotations.NonNull;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.convert.support.GenericConversionService;
import org.springframework.session.config.SessionRepositoryCustomizer;
import org.springframework.session.jdbc.JdbcIndexedSessionRepository;
import org.springframework.session.jdbc.PostgreSqlJdbcIndexedSessionRepositoryCustomizer;
import org.springframework.session.web.http.CookieSerializer;
import se.eris.rrpg.remoterpg.security.KeptSessionRepository;
import se.eris.rrpg.remoterpg.security.KeptSessions;
import se.eris.rrpg.remoterpg.security.NextSessionId;
import se.eris.rrpg.remoterpg.security.SessionAttributeJson;
import se.eris.rrpg.remoterpg.security.SignedInRequests;

/**
 * The HTTP sessions in the database (Spring Session JDBC). An attribute that two requests of one browser add at once,
 * each to its own copy of the session (two tabs entering the same campaign, say, see
 * {@link se.eris.rrpg.remoterpg.security.SessionLogin}), is written by the second as an update of the first's, rather
 * than failing as a second row of the same name. Attributes are kept as JSON of the kinds sessions hold
 * ({@link SessionAttributeJson}).
 */
@Configuration
class HttpSessionConfig {

    @Bean
    @NonNull PostgreSqlJdbcIndexedSessionRepositoryCustomizer upsertSessionAttributes() {
        return new PostgreSqlJdbcIndexedSessionRepositoryCustomizer();
    }

    /** The session cookie as Spring Boot sets it up, read only when it holds an id of ours ({@link OwnSessionIds}). */
    @Bean
    static @NonNull BeanPostProcessor ownSessionIds() {
        return new BeanPostProcessor() {
            @Override
            public Object postProcessAfterInitialization(@NonNull Object bean, @NonNull String name) {
                return bean instanceof CookieSerializer cookies ? new OwnSessionIds(cookies) : bean;
            }
        };
    }

    /**
     * The sessions with a login or sign-in kept in memory, in front of the ones in the database
     * ({@link KeptSessionRepository}), unless {@code rrpg.sessions.in-memory} is false: then the database's own.
     */
    @Bean
    static @NonNull BeanPostProcessor sessionsKeptInMemory(ObjectProvider<KeptSessions> kept,
                                                           ObjectProvider<SignedInRequests> requests) {
        return new BeanPostProcessor() {
            @Override
            public Object postProcessAfterInitialization(@NonNull Object bean, @NonNull String name) {
                if (!(bean instanceof JdbcIndexedSessionRepository inDatabase) || !kept.getObject().enabled()) {
                    return bean;
                }
                NextSessionId ids = new NextSessionId();
                inDatabase.setSessionIdGenerator(ids);
                return new KeptSessionRepository<>(inDatabase, kept.getObject(), ids,
                        SessionAttributeJson.writing()::convert, SessionAttributeJson.reading()::convert,
                        requests.getObject());
            }
        };
    }

    /** Attributes kept as JSON of the kinds sessions hold, never as Java serialization ({@link SessionAttributeJson}). */
    @Bean
    @NonNull SessionRepositoryCustomizer<JdbcIndexedSessionRepository> jsonSessionAttributes() {
        GenericConversionService conversions = new GenericConversionService();
        conversions.addConverter(Object.class, byte[].class, SessionAttributeJson.writing());
        conversions.addConverter(byte[].class, Object.class, SessionAttributeJson.reading());
        return repository -> repository.setConversionService(conversions);
    }
}
