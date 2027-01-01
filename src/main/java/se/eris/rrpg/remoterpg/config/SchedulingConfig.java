package se.eris.rrpg.remoterpg.config;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.DependsOn;
import org.springframework.core.task.SimpleAsyncTaskExecutor;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;

/**
 * A dedicated scheduler for the application's {@code @Scheduled} tasks (such as the presence sweep). Named
 * {@code taskScheduler} so it is chosen unambiguously, since the WebSocket broker contributes schedulers of its own.
 * Also the threads that recalculate fog of war automatically, away from the requests that change the board.
 */
@Configuration
@EnableScheduling
@EnableConfigurationProperties(FogProperties.class)
public class SchedulingConfig {

    /** The scheduler of what watches whether the games are saved. */
    public static final String WATCHES = "watchScheduler";

    @Bean
    ThreadPoolTaskScheduler taskScheduler() {
        ThreadPoolTaskScheduler scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(1);
        scheduler.setThreadNamePrefix("app-scheduler-");
        return scheduler;
    }

    /**
     * For the two tasks that tell the game masters and the admins that the games are not saved: threads of their own,
     * one for each, as the other tasks share one and ask the database, which may keep them waiting just then.
     */
    @Bean(WATCHES)
    ThreadPoolTaskScheduler watchScheduler() {
        ThreadPoolTaskScheduler scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(2);
        scheduler.setThreadNamePrefix("app-watch-");
        return scheduler;
    }

    /**
     * Recalculates fog of war after changes to the board (see FogService#autoRecalculate), each time on a virtual
     * thread of its own, which waits for its place and its campaign's turn, and leaves the calculation to
     * {@link #fogExecutor} or {@link #heavyFogExecutor} (see FogThreads). One per map at most, as the requests for a map
     * are merged. It ends before those two do, and once FogService has waited for the runs that matter.
     */
    @Bean
    @DependsOn({"fogExecutor", "heavyFogExecutor"})
    SimpleAsyncTaskExecutor fogRuns() {
        SimpleAsyncTaskExecutor executor = new SimpleAsyncTaskExecutor("fog-run-");
        executor.setVirtualThreads(true);
        executor.setTaskTerminationTimeout(2_000);
        return executor;
    }

    /**
     * Has the sheets that roll on a changed tables project worked out again, each project on a virtual thread of its
     * own (see TableRefreshes).
     */
    @Bean
    SimpleAsyncTaskExecutor tableRefreshRuns() {
        SimpleAsyncTaskExecutor executor = new SimpleAsyncTaskExecutor("table-refresh-");
        executor.setVirtualThreads(true);
        executor.setTaskTerminationTimeout(10_000);
        return executor;
    }

    /**
     * Works out what is in view and lit for the recalculations. Two threads unless set: it takes a lot of
     * work on a large map, and must neither hold up the requests that cause it nor take every processor.
     */
    @Bean
    ThreadPoolTaskExecutor fogExecutor(FogProperties fog) {
        return fogThreads("fog-", fog.threads());
    }

    /** As {@link #fogExecutor}, for what a request asks for: a virtual thread that calculates takes the others' time. */
    @Bean
    ThreadPoolTaskExecutor fogRequestExecutor(FogProperties fog) {
        return fogThreads("fog-request-", fog.requestThreads());
    }

    /** As {@link #fogExecutor}, for the maps that take long, also when a request asks for them. */
    @Bean
    ThreadPoolTaskExecutor heavyFogExecutor(FogProperties fog) {
        return fogThreads("heavy-fog-", fog.threads());
    }

    private static ThreadPoolTaskExecutor fogThreads(String prefix, int threads) {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(threads);
        executor.setMaxPoolSize(threads);
        executor.setThreadNamePrefix(prefix);
        executor.setAcceptTasksAfterContextClose(true); // of the runs that are under way then
        executor.setWaitForTasksToCompleteOnShutdown(true);
        executor.setAwaitTerminationSeconds(10);
        return executor;
    }
}
