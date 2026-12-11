package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.dto.BoardEvent;

import java.util.UUID;

/**
 * What of the campaigns' events is posted in their Discord channels, as {@code ws.BoardEventPublisher} sends them: a
 * handout opened for the players ({@link CampaignDiscord#handoutOpened}), and a fight's turns
 * ({@link DiscordTurns}). It only hands them on, so it holds up no event.
 */
@Service
public class DiscordEvents {

    private final CampaignDiscord discord;
    private final DiscordTurns turns;

    public DiscordEvents(CampaignDiscord discord, DiscordTurns turns) {
        this.discord = discord;
        this.turns = turns;
    }

    /** An event sent in the campaign, as the GM gets it. */
    public void seen(UUID sessionId, BoardEvent event) {
        switch (event.type()) {
            case HANDOUT_OPENED -> discord.handoutOpened(sessionId, event.handout());
            case COMBAT_UPDATED -> turns.combatUpdated(sessionId, event.mapId(), event.combat());
            default -> {
                // Nothing else is posted.
            }
        }
    }
}
