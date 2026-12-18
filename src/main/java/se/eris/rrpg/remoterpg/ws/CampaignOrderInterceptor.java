package se.eris.rrpg.remoterpg.ws;

import org.jspecify.annotations.Nullable;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessageHandler;
import org.springframework.messaging.simp.annotation.support.SimpAnnotationMethodMessageHandler;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ExecutorChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.util.UUID;

/**
 * Handles each command a client sends about a campaign in the campaign's turn (see {@link CampaignOrder}): the turn is
 * taken on the thread that handles the command, before the handler runs, and ended after it, once the command's
 * events have been sent.
 * <p>
 * Each command is handed to every handler of the channel, one after the other: the app's (the annotated methods), the
 * broker's and the one of the users' destinations. Only the app's handles a command to {@code /app/...}; the others
 * pass it by, so the turn is taken for the app's handler alone, not once for each.
 */
@Component
public class CampaignOrderInterceptor implements ExecutorChannelInterceptor {

    private final CampaignOrder order;

    public CampaignOrderInterceptor(CampaignOrder order) {
        this.order = order;
    }

    @Override
    public Message<?> beforeHandle(Message<?> message, MessageChannel channel, MessageHandler handler) {
        UUID campaign = campaignOf(message, handler);
        if (campaign != null) {
            order.lock(campaign);
        }
        return message;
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
