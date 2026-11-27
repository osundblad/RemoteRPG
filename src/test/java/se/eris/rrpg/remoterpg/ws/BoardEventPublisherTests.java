package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.service.DragSnapshots;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.CampaignMembers.CampaignEvent;

import java.util.List;
import java.util.UUID;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Events of several campaigns at once go each to its own campaign. */
class BoardEventPublisherTests {

    private final SimpMessagingTemplate template = mock(SimpMessagingTemplate.class);
    private final PlayerFilter filter = mock(PlayerFilter.class);
    private final BoardEventPublisher publisher = new BoardEventPublisher(template, filter, mock(FogService.class),
            mock(DragSnapshots.class));

    @Test
    void eachEventGoesToItsOwnCampaign() {
        UUID first = UUID.randomUUID();
        UUID second = UUID.randomUUID();
        BoardEvent renamedHere = BoardEvent.gmViewRequest();
        BoardEvent renamedThere = BoardEvent.gmViewRequest();
        when(filter.forPlayers(renamedHere)).thenReturn(renamedHere);
        when(filter.forPlayers(renamedThere)).thenReturn(renamedThere);

        publisher.publishEach(List.of(new CampaignEvent(first, renamedHere), new CampaignEvent(second, renamedThere)));

        verify(template).convertAndSend(BoardEventPublisher.gmTopic(first), renamedHere);
        verify(template).convertAndSend(BoardEventPublisher.playersTopic(first), renamedHere);
        verify(template).convertAndSend(BoardEventPublisher.gmTopic(second), renamedThere);
        verify(template).convertAndSend(BoardEventPublisher.playersTopic(second), renamedThere);
    }
}
