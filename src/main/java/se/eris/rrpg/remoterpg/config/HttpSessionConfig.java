package se.eris.rrpg.remoterpg.config;

import org.jspecify.annotations.NonNull;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.session.jdbc.PostgreSqlJdbcIndexedSessionRepositoryCustomizer;

/**
 * The HTTP sessions in the database (Spring Session JDBC). An attribute that two requests of one browser add at once,
 * each to its own copy of the session (two tabs entering the same campaign, say, see
 * {@link se.eris.rrpg.remoterpg.security.SessionLogin}), is written by the second as an update of the first's, rather
 * than failing as a second row of the same name.
 */
@Configuration
class HttpSessionConfig {

    @Bean
    @NonNull PostgreSqlJdbcIndexedSessionRepositoryCustomizer upsertSessionAttributes() {
        return new PostgreSqlJdbcIndexedSessionRepositoryCustomizer();
    }
}
