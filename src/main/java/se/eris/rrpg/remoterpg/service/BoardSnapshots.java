package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.dto.AreaDto;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.ParticipantDto;
import se.eris.rrpg.remoterpg.dto.Presence;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.ws.PresenceService;

import java.util.List;
import java.util.Objects;
import java.util.UUID;

/**
 * The board as a participant gets it when they enter a campaign or load it again: every map they may see with what is
 * on it (for players, only what the fog lets through), the people, and the campaign's rules, states and recent rolls.
 * Changes after that come as board events.
 */
@Service
public class BoardSnapshots {

    private final GameSessionRepository sessions;
    private final ParticipantRepository participants;
    private final GameMapRepository maps;
    private final FogService fog;
    private final LightService lights;
    private final PresenceService presence;
    private final CampaignStates campaignStates;
    private final HitLocations hitLocations;
    private final CampaignStats campaignStats;
    private final CampaignSkills campaignSkills;
    private final CampaignGears campaignGears;
    private final DiceRolls diceRolls;
    private final SheetLayouts sheetLayouts;
    private final Users userService;
    /** The campaign's tokens, and their characters' descriptions. */
    private final TokenCache tokenCache;
    private final BoardCaches caches;

    public BoardSnapshots(GameSessionRepository sessions, ParticipantRepository participants, GameMapRepository maps,
                          FogService fog, LightService lights, PresenceService presence,
                          CampaignStates campaignStates, HitLocations hitLocations, CampaignStats campaignStats,
                          CampaignSkills campaignSkills, CampaignGears campaignGears, DiceRolls diceRolls,
                          SheetLayouts sheetLayouts, Users userService, BoardCaches caches) {
        this.sessions = sessions;
        this.participants = participants;
        this.maps = maps;
        this.fog = fog;
        this.lights = lights;
        this.presence = presence;
        this.campaignStates = campaignStates;
        this.hitLocations = hitLocations;
        this.campaignStats = campaignStats;
        this.campaignSkills = campaignSkills;
        this.campaignGears = campaignGears;
        this.diceRolls = diceRolls;
        this.sheetLayouts = sheetLayouts;
        this.userService = userService;
        this.tokenCache = caches.tokens();
        this.caches = caches;
    }

    @Transactional(readOnly = true)
    public BoardSnapshot snapshot(ParticipantPrincipal actor, UUID sessionId) {
        return snapshot(actor, sessionId, false);
    }

    /**
     * The board as the caller sees it. With {@code asPlayers} the GM gets exactly what the players get, to check
     * what they can see; for players the flag changes nothing.
     */
    @Transactional(readOnly = true)
    public BoardSnapshot snapshot(ParticipantPrincipal actor, UUID sessionId, boolean asPlayers) {
        return snapshot(actor, sessionId, asPlayers, null);
    }

    /**
     * {@link #snapshot(ParticipantPrincipal, UUID, boolean)}, for the GM also with the map {@code besides} (null for
     * none) when it is hidden from the players: as they would get it.
     */
    @Transactional(readOnly = true)
    public BoardSnapshot snapshot(ParticipantPrincipal actor, UUID sessionId, boolean asPlayers, UUID besides) {
        Authorization.requireMember(actor, sessionId);
        GameSession session = session(sessionId);
        boolean seesAll = actor.isGm() && !asPlayers;
        // The GM gets every map; players only the revealed ones, and on those only what the fog lets through.
        List<MapBoardDto> boards = maps.findBySessionIdOrderBySortOrder(sessionId).stream()
                .filter(map -> seesAll || map.isRevealed() || actor.isGm() && map.getId().equals(besides))
                .map(map -> mapBoard(seesAll, map))
                .toList();
        return new BoardSnapshot(
                session.getId(),
                session.getName(),
                actor.isGm() ? session.getJoinCode() : null,
                BoardSettings.settingsOf(session),
                boards,
                participants.findBySessionIdOrderByCreatedAt(sessionId).stream()
                        .map(p -> participantDto(p, presence.presenceOf(sessionId, p.getId()), session))
                        .toList(),
                campaignStates.list(sessionId),
                hitLocations.get(sessionId),
                campaignStats.list(sessionId),
                campaignSkills.list(sessionId),
                session.getRules().trackExperience(),
                session.getRules().statModifierStyle(),
                campaignGears.list(sessionId),
                session.getRules().derivedValues(),
                session.getRules().tablesProjectIds(),
                diceRolls.visibleTo(actor, sessionId, asPlayers),
                sheetLayouts.get(sessionId).full(),
                sheetLayouts.get(sessionId).panel(),
                session.getRules().fields());
    }

    /**
     * GM only: a map, hidden from the players or not, as they would get it with one more PC at ({@code x}, {@code y}),
     * seeing as far as the map's default vision: for the GM's player view, to look from there. Nothing is saved, and the players get
     * nothing new.
     */
    @Transactional(readOnly = true)
    public MapBoardDto previewMap(ParticipantPrincipal actor, UUID sessionId, UUID mapId, double x, double y) {
        Authorization.requireGm(actor, sessionId);
        BoardValidation.requireCoordinate(x);
        BoardValidation.requireCoordinate(y);
        GameMap map = maps.findById(mapId)
                .filter(m -> m.getSessionId().equals(sessionId))
                .orElseThrow(() -> Errors.notFound("Map not found"));
        return mapBoard(false, map, fog.previewContext(map.getSessionId(), mapId, x, y, map.getDefaultVisionRadius()));
    }

    private MapBoardDto mapBoard(boolean seesAll, GameMap map) {
        // Players get what the fog lets through (walls and doors in explored areas). Secret doors they have not found
        // yet are sent as plain walls.
        return mapBoard(seesAll, map, seesAll ? FogContext.disabled() : fog.context(map.getId()));
    }

    /** The map with what {@code known} lets through, unless the caller {@code seesAll}. */
    private MapBoardDto mapBoard(boolean seesAll, GameMap map, FogContext known) {
        UUID mapId = map.getId();
        return new MapBoardDto(
                mapId,
                map.getName(),
                map.getMapImageId(),
                map.isFogEnabled(),
                map.isAutoRecalculateFog(),
                map.isRevealed(),
                map.getOriginX(),
                map.getOriginY(),
                map.getWorldWidth(),
                map.getWorldHeight(),
                map.isShowGrid(),
                map.getGridColor(),
                map.getImageScale(),
                map.getImageOffsetX(),
                map.getImageOffsetY(),
                map.getGridOpacity(),
                map.getBackgroundColor(),
                map.getDefaultVisionRadius(),
                map.getSortOrder(),
                map.isTurnsEnabled(),
                map.getTurn(),
                map.isStatesEnabled(),
                map.isStateTurnsGmOnly(),
                AreaDto.from(map.getPcArea()),
                AreaDto.from(map.getNpcArea()),
                AreaDto.from(map.getObjectArea()),
                map.isDark(),
                map.getAmbientLight(),
                map.getAmbientSight(),
                map.isBakedLighting(),
                tokenCache.onMap(map.getSessionId(), mapId).stream()
                        .filter(t -> seesAll || known.tokenVisible(t.type(), t.revealed(), t.x(), t.y()))
                        .map(t -> seesAll ? t : t.redacted(map.isStateTurnsGmOnly())).toList(),
                caches.strokes().onMap(map.getSessionId(), mapId).stream()
                        .filter(s -> known.strokeVisible(s.playerDrawn(), s.points()))
                        .toList(),
                caches.walls().onMap(map.getSessionId(), mapId).stream()
                        .map(w -> seesAll ? w : known.playerView(w))
                        .filter(Objects::nonNull)
                        .toList(),
                caches.notes().onMap(map.getSessionId(), mapId).stream()
                        .filter(n -> seesAll || n.revealed())
                        .map(n -> seesAll ? n : n.redacted())
                        .toList(),
                caches.objects().onMap(map.getSessionId(), mapId).stream()
                        .filter(o -> seesAll || known.objectVisible(o))
                        .toList(),
                (seesAll ? fog.context(mapId) : known).toDto(),
                lights.glows(map, known),
                caches.floors().onMap(map.getSessionId(), mapId).stream()
                        .filter(f -> seesAll || known.floorVisible(f))
                        .toList());
    }

    private ParticipantDto participantDto(Participant participant, Presence presence, GameSession session) {
        return ParticipantDto.from(participant, presence, session.getOwnerUserId(),
                userService.isAdmin(participant.getUserId()));
    }

    private GameSession session(UUID sessionId) {
        return sessions.findById(sessionId).orElseThrow(() -> Errors.notFound("Session not found"));
    }
}
