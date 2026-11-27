package se.eris.rrpg.remoterpg;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.autoconfigure.WebMvcProperties;
import org.springframework.boot.webmvc.test.autoconfigure.MockMvcBuilderCustomizer;
import org.springframework.context.annotation.Bean;

/**
 * Sets up MockMvc's dispatcher servlet as the server's is, where Spring Boot does not: it publishes no event for each
 * request ({@code spring.mvc.publish-request-handled-events}), which would read the HTTP session to name it.
 */
@TestConfiguration(proxyBeanMethods = false)
public class MockMvcAsServed {

    @Bean
    MockMvcBuilderCustomizer publishEventsAsServed(WebMvcProperties properties) {
        return builder -> builder.addDispatcherServletCustomizer(servlet ->
                servlet.setPublishEvents(properties.isPublishRequestHandledEvents()));
    }
}
