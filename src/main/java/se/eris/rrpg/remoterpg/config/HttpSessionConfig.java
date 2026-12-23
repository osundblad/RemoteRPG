package se.eris.rrpg.remoterpg.config;

import org.jspecify.annotations.NonNull;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.convert.support.GenericConversionService;
import org.springframework.core.serializer.support.SerializingConverter;
import org.springframework.session.config.SessionRepositoryCustomizer;
import org.springframework.session.jdbc.JdbcIndexedSessionRepository;
import org.springframework.session.jdbc.PostgreSqlJdbcIndexedSessionRepositoryCustomizer;

/**
 * The HTTP sessions in the database (Spring Session JDBC). An attribute that two requests of one browser add at once,
 * each to its own copy of the session (two tabs entering the same campaign, say, see
 * {@link se.eris.rrpg.remoterpg.security.SessionLogin}), is written by the second as an update of the first's, rather
 * than failing as a second row of the same name. Attributes are read through a filter ({@link SessionAttributeReading}).
 */
@Configuration
class HttpSessionConfig {

    @Bean
    @NonNull PostgreSqlJdbcIndexedSessionRepositoryCustomizer upsertSessionAttributes() {
        return new PostgreSqlJdbcIndexedSessionRepositoryCustomizer();
    }

    /** Attributes written as Spring Session does, and read only as far as {@link SessionAttributeReading} allows. */
    @Bean
    @NonNull SessionRepositoryCustomizer<JdbcIndexedSessionRepository> filteredSessionAttributes() {
        GenericConversionService conversions = new GenericConversionService();
        conversions.addConverter(Object.class, byte[].class, new SerializingConverter());
        conversions.addConverter(byte[].class, Object.class,
                new SessionAttributeReading(HttpSessionConfig.class.getClassLoader()));
        return repository -> repository.setConversionService(conversions);
    }
}
