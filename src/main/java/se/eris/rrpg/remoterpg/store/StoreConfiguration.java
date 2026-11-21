package se.eris.rrpg.remoterpg.store;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/** Binds the play state's settings ({@code rrpg.store.*}). */
@Configuration
@EnableConfigurationProperties(StoreProperties.class)
class StoreConfiguration {
}
