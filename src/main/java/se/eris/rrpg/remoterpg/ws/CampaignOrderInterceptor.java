package se.eris.rrpg.remoterpg.ws;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessageHandler;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.annotation.support.SimpAnnotationMethodMessageHandler;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ExecutorChannelInterceptor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.util.UUID;

/**
 * Handles each command a client sends about a campaign in the campaign's turn (see {@link CampaignOrder}): the turn is
 * taken on the thread that handles the command, before the handler runs, and ended after it, once the command's
 * events have been sent.
 * <p>
 * The turn may be long in coming, so the sender is checked again in it ({@link InboundGuard#stillHolds}): a command of
 * somebody who was removed, blocked or made a player while it waited is dropped. One whose check fails is too, and its
 * sender told, as of a command that fails ({@link NotChecked}).
 * <p>
 * Each command is handed to every handler of the channel, one after the other: the app's (the annotated methods), the
 * broker's and the one of the users' destinations. Only the app's handles a command to {@code /app/...}; the others
 * pass it by, so the turn is taken for the app's handler alone, not once for each.
 */
@Slf4j
@Component
public class CampaignOrderInterceptor implements ExecutorChannelInterceptor {

    /**
     * A command was dropped as its sender could not be checked: for {@link BoardEventPublisher}, which cannot be asked
     * here, as it needs the channels this is made for.
     */
    record NotChecked(String connection, Exception cause) {
    }

    private final CampaignOrder order;
    private final InboundGuard guard;
    private final ApplicationEventPublisher events;

    public CampaignOrderInterceptor(CampaignOrder order, InboundGuard guard, ApplicationEventPublisher events) {
        this.events = events;
        this.order = order;
        this.guard = guard;
    }

    /**
     * A command that is dropped has its turn ended here, and goes on without its destination, so that no handler does
     * anything with it. Were it stopped here instead, the interceptors after this one would hear nothing of it; the one
     * that hands on the connection's next command is among them, and would never do so again.
     */
    @Override
    public Message<?> beforeHandle(Message<?> message, MessageChannel channel, MessageHandler handler) {
        UUID campaign = campaignOf(message, handler);
        if (campaign == null) {
            return message;
        }
        try {
            if (holdsInTurn(campaign, message)) {
                return message;
            }
            guard.closeEnded(message);
        } catch (RuntimeException e) {
            tellSender(message, e);
        }
        return withoutDestination(message);
    }

    /** Tells the sender, if that can be done: whatever comes of it, the command is to end as one that is dropped. */
    private void tellSender(Message<?> command, RuntimeException cause) {
        String connection = SimpMessageHeaderAccessor.getSessionId(command.getHeaders());
        if (connection == null) {
            return;
        }
        try {
            events.publishEvent(new NotChecked(connection, cause));
        } catch (RuntimeException e) {
            log.warn("The sender of a command that could not be checked was not told", e);
        }
    }

    private static Message<?> withoutDestination(Message<?> command) {
        StompHeaderAccessor headers = StompHeaderAccessor.wrap(command);
        headers.removeHeader(SimpMessageHeaderAccessor.DESTINATION_HEADER);
        return MessageBuilder.createMessage(command.getPayload(), headers.getMessageHeaders());
    }

    /** Takes the campaign's turn for the command, and keeps it only when its sender still holds. */
    private boolean holdsInTurn(UUID campaign, Message<?> message) {
        order.lock(campaign);
        boolean holds = false;
        try {
            holds = guard.stillHolds(message);
        } finally {
            if (!holds) {
                order.unlock(campaign);
            }
        }
        return holds;
    }

    @Override
    public void afterMessageHandled(Message<?> message, MessageChannel channel, MessageHandler handler,
                                    @Nullable Exception ex) {
        UUID campaign = campaignOf(message, handler);
        if (campaign != null) {
            order.unlock(campaign);
        }
    }

    /** The campaign of a command (SEND to /app/session/{id}/...); null for anything else. */
    private static @Nullable UUID campaignOf(Message<?> message, MessageHandler handler) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (!(handler instanceof SimpAnnotationMethodMessageHandler) || accessor == null
                || !StompCommand.SEND.equals(accessor.getCommand())) {
            return null;
        }
        return CampaignOrder.campaignOf(accessor.getDestination());
    }
}
