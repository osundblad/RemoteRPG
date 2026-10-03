package se.eris.rrpg.remoterpg.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;

/**
 * A dedicated scheduler for the application's {@code @Scheduled} tasks (such as the presence sweep). Named
 * {@code taskScheduler} so it is chosen unambiguously, since the WebSocket broker contributes schedulers of its own.
 */
@Configuration
class SchedulingConfig {

    @Bean
    ThreadPoolTaskScheduler taskScheduler() {
        ThreadPoolTaskScheduler scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(1);
        scheduler.setThreadNamePrefix("app-scheduler-");
        return scheduler;
    }
}
