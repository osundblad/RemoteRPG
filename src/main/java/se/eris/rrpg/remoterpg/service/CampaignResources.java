package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Resource;
import se.eris.rrpg.remoterpg.domain.Rest;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.ResourcesRequest;
import se.eris.rrpg.remoterpg.repository.CampaignStatRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/** The campaign's resources and rests ({@link Resource}, {@link Rest}), which the GM saves on the Campaign page. */
@Service
@Transactional
public class CampaignResources {

    private final GameSessionRepository sessions;
    private final CampaignStatRepository stats;
    private final CharacterSheets characterSheets;
    private final TokenCache tokenCache;

    public CampaignResources(GameSessionRepository sessions, CampaignStatRepository stats,
                             CharacterSheets characterSheets, TokenCache tokenCache) {
        this.sessions = sessions;
        this.stats = stats;
        this.characterSheets = characterSheets;
        this.tokenCache = tokenCache;
    }

    /**
     * Saves the campaign's resources and rests (GM), checked against its stats and attributes, which a maximum's
     * formula may read. Everybody gets them as stored, the sheets are sent again with the resources they now have, and
     * everybody gets the PC tokens whose resources everybody sees changed.
     */
    public RulesUpdate update(ParticipantPrincipal actor, UUID sessionId, @Nullable ResourcesRequest request) {
        Authorization.requireGm(actor, sessionId);
        GameSession session = sessions.require(sessionId);
        Set<String> readable = new HashSet<>();
        stats.findBySessionIdOrderBySortOrder(sessionId).forEach(s -> readable.add(s.getAbbreviation()));
        readable.addAll(SheetFields.keys(session.getRules().fields()));
        List<Rest> rests;
        List<Resource> resources;
        try {
            rests = SheetResources.checkedRests(request == null ? null : request.rests());
            resources = SheetResources.checked(request == null ? null : request.resources(), rests, readable);
        } catch (IllegalArgumentException e) {
            throw Errors.badRequest(e.getMessage());
        }
        session.setRules(session.getRules().withResources(resources).withRests(rests));
        sessions.save(session);
        List<CharacterSheets.Change> sheets = characterSheets.refreshSheets(sessionId);
        // the tokens of characters with a sheet came with its change; the others (no sheet) are sent here
        Set<UUID> sent = new HashSet<>();
        sheets.forEach(change -> change.tokens().stream().map(BoardEvent::token).filter(Objects::nonNull)
                .forEach(t -> sent.add(t.id())));
        List<BoardEvent> tokens = new ArrayList<>();
        tokenCache.sharedChanged(sessionId).forEach((mapId, list) -> list.stream()
                .filter(t -> !sent.contains(t.id()))
                .forEach(t -> tokens.add(BoardEvent.tokenUpdated(mapId, t))));
        return RulesUpdate.withWounds(BoardEvent.resourcesChanged(resources, rests), sheets, tokens);
    }
}
