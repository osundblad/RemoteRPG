package se.eris.rrpg.remoterpg.config;

import org.jspecify.annotations.NonNull;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.event.SmartApplicationListener;
import org.springframework.core.task.VirtualThreadTaskExecutor;
import org.springframework.messaging.handler.invocation.HandlerMethodArgumentResolver;
import org.springframework.messaging.simp.annotation.support.SimpAnnotationMethodMessageHandler;
import org.springframework.messaging.simp.broker.SimpleBrokerMessageHandler;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.messaging.simp.user.SimpUserRegistry;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.util.unit.DataSize;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketTransportRegistration;
import org.springframework.web.socket.handler.WebSocketHandlerDecorator;
import org.springframework.web.socket.messaging.StompSubProtocolHandler;
import org.springframework.web.socket.messaging.SubProtocolWebSocketHandler;
import org.springframework.web.socket.server.support.DefaultHandshakeHandler;
import se.eris.rrpg.remoterpg.ws.CampaignOrderInterceptor;
import se.eris.rrpg.remoterpg.ws.ClientFrames;
import se.eris.rrpg.remoterpg.ws.InboundGuard;
import se.eris.rrpg.remoterpg.ws.PacedUpgradeStrategy;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;
import se.eris.rrpg.remoterpg.ws.ReadingWork;
import se.eris.rrpg.remoterpg.ws.StompLoginResolver;
import se.eris.rrpg.remoterpg.ws.WaitingFrames;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

@Configuration
@EnableWebSocketMessageBroker
class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    private final InboundGuard inboundGuard;
    private final CampaignOrderInterceptor campaignOrder;
    private final ParticipantSockets participantSockets;
    private final WaitingFrames waitingFrames;
    private final ClientFrames clientFrames;
    private final String[] extraAllowedOrigins;
    private final PacedUpgradeStrategy upgrades;

    WebSocketConfig(InboundGuard inboundGuard, CampaignOrderInterceptor campaignOrder,
                    ParticipantSockets participantSockets, WaitingFrames waitingFrames, ClientFrames clientFrames,
                    @Value("${rrpg.allowed-origins:}") String allowedOrigins,
                    @Value(PacedUpgradeStrategy.READ_PACE) DataSize readPace) {
        this.upgrades = new PacedUpgradeStrategy(new ReadingWork(), readPace);
        this.inboundGuard = inboundGuard;
        this.campaignOrder = campaignOrder;
        this.participantSockets = participantSockets;
        this.waitingFrames = waitingFrames;
        this.clientFrames = clientFrames;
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
        var endpoint = registry.addEndpoint("/ws")
                .setHandshakeHandler(new DefaultHandshakeHandler(upgrades));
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
        // What waits is counted until each handler has handled it, whatever the others do with it (see
        // WaitingFrames, first so that it hears of every handler's task); then the guard: a message it drops never
        // waits for its campaign's turn
        registration.interceptors(waitingFrames, inboundGuard, campaignOrder);
    }

    /**
     * Has the STOMP handler read clients' frames in the order the app's client sends them (see {@link ClientFrames}),
     * mark each command it reads with the WebSocket message it came in (see {@link WaitingFrames}), and publish only
     * the events of connections (see {@link StompEventPublisher}), once every bean is made: the handler is made with
     * the endpoint's registry, which gives it the application as its publisher.
     */
    @Bean
    SmartInitializingSingleton prepareStompHandler(
            @Qualifier("subProtocolWebSocketHandler") ObjectProvider<WebSocketHandler> handler,
            ApplicationEventPublisher events, ObjectProvider<SimpUserRegistry> userRegistry) {
        return () -> {
            SubProtocolWebSocketHandler subProtocols =
                    (SubProtocolWebSocketHandler) WebSocketHandlerDecorator.unwrap(handler.getObject());
            // Spring's own registry of users, which hears of connections through the application's events
            SmartApplicationListener registry = (SmartApplicationListener) userRegistry.getObject();
            subProtocols.getProtocolHandlers().stream()
                    .filter(StompSubProtocolHandler.class::isInstance)
                    .map(StompSubProtocolHandler.class::cast)
                    .forEach(stomp -> {
                        // Before the header initializer, which is set on the decoder; each connection's decoder is
                        // made with this one as it opens
                        stomp.setDecoder(clientFrames);
                        // Spring sets none of its own
                        stomp.setHeaderInitializer(waitingFrames);
                        stomp.setApplicationEventPublisher(
                                new StompEventPublisher(events, registry::onApplicationEvent));
                    });
        };
    }

    /** The executor of the commands clients send: a virtual thread for each (see above). */
    @Bean
    @NonNull VirtualThreadTaskExecutor inboundExecutor() {
        return new VirtualThreadTaskExecutor("ws-inbound-");
    }

    /** Gives the handlers the connection's campaign login as a parameter. */
    @Override
    public void addArgumentResolvers(List<HandlerMethodArgumentResolver> resolvers) {
        resolvers.add(new StompLoginResolver());
    }

    /** Puts {@link StompLoginResolver} before Spring's own resolver of principals (see {@link ArgumentResolvers}). */
    @Bean
    static @NonNull BeanPostProcessor stompLoginResolverFirst() {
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

    /**
     * Gives the broker its subscriptions ({@link BrokerSubscriptions}, none kept of a connection that has
     * disconnected), and has it match each subscription to the one destination it names
     * ({@link ExactDestinationMatcher}). Set on the broker alone, once it is made: {@link
     * MessageBrokerRegistry#setPathMatcher} would set the matcher on the handlers' mappings too, whose destinations
     * have ids in braces.
     */
    @Bean
    static @NonNull BeanPostProcessor brokerSubscriptions() {
        return new BeanPostProcessor() {
            @Override
            public Object postProcessAfterInitialization(Object bean, String name) {
                if (bean instanceof SimpleBrokerMessageHandler broker) {
                    broker.setSubscriptionRegistry(new BrokerSubscriptions());
                    broker.setPathMatcher(new ExactDestinationMatcher());
                }
                return bean;
            }
        };
    }

    /**
     * The largest command a client may send, in one WebSocket message or in several: more than any the app sends (a
     * pen's line of 1800 points comes to about 30 KB).
     */
    static final int MAX_MESSAGE = ClientFrames.MAX_COMMAND;

    @Override
    public void configureWebSocketTransport(WebSocketTransportRegistration registration) {
        // What STOMP's decoder puts together from a connection's messages
        registration.setMessageSizeLimit(MAX_MESSAGE);
        // What Tomcat takes in one message, which it otherwise closes with 1009 past 8 KB (16 KB once STOMP's handler
        // has raised it). Tomcat keeps a buffer of this many characters for each connection.
        registration.addDecoratorFactory(handler -> new WebSocketHandlerDecorator(handler) {
            @Override
            public void afterConnectionEstablished(WebSocketSession session) throws Exception {
                session.setTextMessageSizeLimit(MAX_MESSAGE);
                super.afterConnectionEstablished(session);
            }
        });
        // Tracks each participant's connections, so they can be closed when the participant changes (see
        // ParticipantSockets).
        registration.addDecoratorFactory(participantSockets);
    }
}
