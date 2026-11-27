package se.eris.rrpg.remoterpg.config;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.messaging.simp.annotation.support.PrincipalMethodArgumentResolver;
import org.springframework.messaging.simp.annotation.support.SimpAnnotationMethodMessageHandler;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerAdapter;
import org.springframework.web.servlet.mvc.method.annotation.ServletRequestMethodArgumentResolver;
import se.eris.rrpg.remoterpg.TestcontainersConfiguration;
import se.eris.rrpg.remoterpg.web.GeneratorUserResolver;
import se.eris.rrpg.remoterpg.web.HttpLoginResolver;
import se.eris.rrpg.remoterpg.ws.StompLoginResolver;

import java.util.List;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * In the running app the campaign login's resolvers come before Spring's own resolvers of principals, which would take
 * a {@code ParticipantPrincipal} parameter too, for the controllers and for the STOMP handlers alike.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class LoginResolversSpringTests {

    @Autowired
    RequestMappingHandlerAdapter http;
    @Autowired
    SimpAnnotationMethodMessageHandler stomp;

    /** Where the first resolver of the type is in the list; -1 for none. */
    private static int indexOf(List<?> resolvers, Class<?> type) {
        return IntStream.range(0, resolvers.size()).filter(i -> type.isInstance(resolvers.get(i)))
                .findFirst().orElse(-1);
    }

    @Test
    void theControllersGetTheLoginBeforeSpringsPrincipal_andWhoWorksWithTableProjects() {
        List<?> resolvers = http.getArgumentResolvers();

        assertThat(indexOf(resolvers, HttpLoginResolver.class)).isNotNegative()
                .isLessThan(indexOf(resolvers, ServletRequestMethodArgumentResolver.class));
        assertThat(resolvers).filteredOn(HttpLoginResolver.class::isInstance).hasSize(1);
        assertThat(resolvers).filteredOn(GeneratorUserResolver.class::isInstance).hasSize(1);
    }

    @Test
    void theStompHandlersGetTheLoginBeforeSpringsPrincipal() {
        List<?> resolvers = stomp.getArgumentResolvers();

        assertThat(indexOf(resolvers, StompLoginResolver.class)).isNotNegative()
                .isLessThan(indexOf(resolvers, PrincipalMethodArgumentResolver.class));
        assertThat(resolvers).filteredOn(StompLoginResolver.class::isInstance).hasSize(1);
    }
}
