package se.eris.rrpg.remoterpg.web;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.domain.DiscordOptions;
import se.eris.rrpg.remoterpg.dto.DiscordConnectRequest;
import se.eris.rrpg.remoterpg.dto.DiscordPostResult;
import se.eris.rrpg.remoterpg.dto.DiscordSettingsDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignDiscord;

import java.util.UUID;
import java.util.concurrent.CompletableFuture;

/**
 * GM: the campaign's Discord channel (see {@link CampaignDiscord}). The requests that wait for Discord answer with a
 * future: the handler returns before Discord is asked, so the campaign's turn, which a change takes for its handler
 * ({@link CampaignOrderFilter}), is not held while Discord answers.
 */
@RestController
@RequestMapping("/api/sessions/{sessionId}/discord")
public class DiscordController {

    private final CampaignDiscord discord;

    public DiscordController(CampaignDiscord discord) {
        this.discord = discord;
    }

    /** GM: the channel as the Campaign page shows it (never its link). */
    @GetMapping
    public DiscordSettingsDto settings(@PathVariable UUID sessionId, ParticipantPrincipal actor) {
        return discord.settings(actor, sessionId);
    }

    /** GM: connects the channel of a webhook's link, once Discord knows it; in place of the one before. */
    @PutMapping
    public CompletableFuture<DiscordSettingsDto> connect(@PathVariable UUID sessionId,
                                                         @RequestBody DiscordConnectRequest request,
                                                         ParticipantPrincipal actor) {
        return discord.connect(actor, sessionId, request == null ? null : request.link());
    }

    /** GM: disconnects the channel; its link is forgotten. */
    @DeleteMapping
    public DiscordSettingsDto disconnect(@PathVariable UUID sessionId, ParticipantPrincipal actor) {
        return discord.disconnect(actor, sessionId);
    }

    /** GM: what is posted in the channel. */
    @PutMapping("/options")
    public DiscordSettingsDto options(@PathVariable UUID sessionId, @RequestBody DiscordOptions options,
                                      ParticipantPrincipal actor) {
        return discord.options(actor, sessionId, options);
    }

    /** GM: posts a test message, saying what will be posted. */
    @PostMapping("/test")
    public CompletableFuture<DiscordPostResult> test(@PathVariable UUID sessionId, ParticipantPrincipal actor) {
        return discord.test(actor, sessionId);
    }

    /** GM: posts that the session is starting, mentioning the players not on the board yet. */
    @PostMapping("/announce")
    public CompletableFuture<DiscordPostResult> announce(@PathVariable UUID sessionId, ParticipantPrincipal actor) {
        return discord.announce(actor, sessionId);
    }
}
