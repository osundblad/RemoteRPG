package se.eris.rrpg.remoterpg.ws;

import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.BoardEvent;

import java.util.UUID;

@Component
public class BoardEventPublisher {

    private final SimpMessagingTemplate template;

    public BoardEventPublisher(SimpMessagingTemplate template) {
        this.template = template;
    }

    public void publish(UUID sessionId, BoardEvent event) {
        template.convertAndSend("/topic/session/" + sessionId + "/board", event);
    }
}
