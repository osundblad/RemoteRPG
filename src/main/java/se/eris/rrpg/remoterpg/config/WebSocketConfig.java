package se.eris.rrpg.remoterpg.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketTransportRegistration;
import se.eris.rrpg.remoterpg.ws.CampaignOrderInterceptor;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;
import se.eris.rrpg.remoterpg.ws.SubscriptionGuard;

import java.util.Arrays;

@Configuration
@EnableScheduling
@EnableWebSocketMessageBroker
class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    private final SubscriptionGuard subscriptionGuard;
    private final CampaignOrderInterceptor campaignOrder;
    private final ParticipantSockets participantSockets;
    private final String[] extraAllowedOrigins;

    WebSocketConfig(SubscriptionGuard subscriptionGuard, CampaignOrderInterceptor campaignOrder,
                    ParticipantSockets participantSockets, @Value("${rrpg.allowed-origins:}") String allowedOrigins) {
        this.subscriptionGuard = subscriptionGuard;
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

    @Override
    public void configureClientInboundChannel(ChannelRegistration registration) {
        // The guard first: a message it drops never waits for its campaign's turn
        registration.interceptors(subscriptionGuard, campaignOrder);
    }

    @Override
    public void configureWebSocketTransport(WebSocketTransportRegistration registration) {
        registration.setMessageSizeLimit(128 * 1024);
        // Tracks each participant's connections, so a removed player can be cut off.
        registration.addDecoratorFactory(participantSockets);
    }
}
