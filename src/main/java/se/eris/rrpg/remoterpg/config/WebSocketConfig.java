package se.eris.rrpg.remoterpg.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.task.VirtualThreadTaskExecutor;
import org.springframework.messaging.handler.invocation.HandlerMethodArgumentResolver;
import org.springframework.messaging.simp.annotation.support.SimpAnnotationMethodMessageHandler;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketTransportRegistration;
import se.eris.rrpg.remoterpg.ws.CampaignOrderInterceptor;
import se.eris.rrpg.remoterpg.ws.InboundGuard;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;
import se.eris.rrpg.remoterpg.ws.StompLoginResolver;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

@Configuration
@EnableWebSocketMessageBroker
class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    private final InboundGuard inboundGuard;
    private final CampaignOrderInterceptor campaignOrder;
    private final ParticipantSockets participantSockets;
    private final String[] extraAllowedOrigins;

    WebSocketConfig(InboundGuard inboundGuard, CampaignOrderInterceptor campaignOrder,
                    ParticipantSockets participantSockets, @Value("${rrpg.allowed-origins:}") String allowedOrigins) {
        this.inboundGuard = inboundGuard;
        this.campaignOrder = campaignOrder;
        this.participantSockets = participantSockets;
        this.extraAllowedOrigins = Arrays.stream(allowedOrigins.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .toArray(String[]::new);
    }

    @Bean
    ThreadPoolTaskScheduler wsHeartbeatScheduler() {
        ThreadPoolTaskScheduler scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(1);
        scheduler.setThreadNamePrefix("ws-heartbeat-");
        return scheduler;
    }

    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        // Same-origin only unless extra origins are configured (needed e.g. for a separate dev server).
        var endpoint = registry.addEndpoint("/ws");
        if (extraAllowedOrigins.length > 0) {
            endpoint.setAllowedOriginPatterns(extraAllowedOrigins);
        }
        // Each command carries the whole state of what it edits, so an older one applied last would undo a newer one.
        registry.setPreserveReceiveOrder(true);
    }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry registry) {
        registry.enableSimpleBroker("/topic", "/queue")
                .setHeartbeatValue(new long[]{10_000, 10_000})
                .setTaskScheduler(wsHeartbeatScheduler());
        registry.setApplicationDestinationPrefixes("/app");
        registry.setUserDestinationPrefix("/user");
        registry.setPreservePublishOrder(true);
    }

    /**
     * The commands clients send are handled each on a virtual thread of its own: a command waits for its campaign's
     * turn on the thread that handles it ({@link CampaignOrderInterceptor}), and with a pool of threads the commands
     * waiting for one busy campaign (a long import, say, or many connections sending at once) could take every thread,
     * so that no other campaign's commands were handled meanwhile. A waiting virtual thread holds none of the threads
     * beneath. Each connection's commands are still handled one at a time, in the order sent (see
     * {@link #registerStompEndpoints}).
     */
    @Override
    public void configureClientInboundChannel(ChannelRegistration registration) {
        registration.executor(inboundExecutor());
        // The guard first: a message it drops never waits for its campaign's turn
        registration.interceptors(inboundGuard, campaignOrder);
    }

    /** The executor of the commands clients send: a virtual thread for each (see above). */
    @Bean
    VirtualThreadTaskExecutor inboundExecutor() {
        return new VirtualThreadTaskExecutor("ws-inbound-");
    }

    /** Gives the handlers the connection's campaign login as a parameter. */
    @Override
    public void addArgumentResolvers(List<HandlerMethodArgumentResolver> resolvers) {
        resolvers.add(new StompLoginResolver());
    }

    /** Puts {@link StompLoginResolver} before Spring's own resolver of principals (see {@link ArgumentResolvers}). */
    @Bean
    static BeanPostProcessor stompLoginResolverFirst() {
        return new BeanPostProcessor() {
            @Override
            public Object postProcessAfterInitialization(Object bean, String name) {
                if (bean instanceof SimpAnnotationMethodMessageHandler handler) {
                    List<HandlerMethodArgumentResolver> resolvers = new ArrayList<>(handler.getArgumentResolvers());
                    handler.setArgumentResolvers(null); // clears them: a list given is added to those there
                    handler.setArgumentResolvers(ArgumentResolvers.first(resolvers, StompLoginResolver.class));
                }
                return bean;
            }
        };
    }

    @Override
    public void configureWebSocketTransport(WebSocketTransportRegistration registration) {
        registration.setMessageSizeLimit(128 * 1024);
        // Tracks each participant's connections, so they can be closed when the participant changes (see
        // ParticipantSockets).
        registration.addDecoratorFactory(participantSockets);
    }
}
