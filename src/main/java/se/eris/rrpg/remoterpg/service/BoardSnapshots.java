package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.dto.AreaDto;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.CombatDto;
import se.eris.rrpg.remoterpg.dto.GlowDto;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

/**
 * The board as a participant gets it when they enter a campaign or load it again: every map they may see with what is
 * on it (for players, only what the fog lets through), the people with their hands and Away, the safety cards open,
 * and the campaign's rules, states and recent rolls.
 * Changes after that come as board events.
 */
@Service
public class BoardSnapshots {

    private final GameSessionRepository sessions;
    private final CampaignMembers members;
    private final GameMapRepository maps;
    private final FogService fog;
    private final LightService lights;
    private final CampaignStates campaignStates;
    private final HitLocations hitLocations;
    private final CampaignStats campaignStats;
    private final CampaignSkills campaignSkills;
    private final CampaignGears campaignGears;
    private final DiceRolls diceRolls;
    private final SheetLayouts sheetLayouts;
    /** The campaign's tokens, and their characters' descriptions. */
    private final TokenCache tokenCache;
    private final BoardCaches caches;
    private final FightLog fightLog;
    private final HandoutCommands handouts;
    private final TableSignals signals;
    private final SafetyCards safetyCards;
    private final ClockCommands clocks;
    /** The fights as the players have them: from here too. */
    private final PlayersFights fights;
    private final UnsavedCampaigns unsaved;
    private final TravelMaps travelMaps;

    public BoardSnapshots(GameSessionRepository sessions, CampaignMembers members, GameMapRepository maps,
                          FogService fog, LightService lights,
                          CampaignStates campaignStates, HitLocations hitLocations, CampaignStats campaignStats,
                          CampaignSkills campaignSkills, CampaignGears campaignGears, DiceRolls diceRolls,
                          SheetLayouts sheetLayouts, BoardCaches caches, FightLog fightLog,
                          HandoutCommands handouts, TableSignals signals, SafetyCards safetyCards,
                          ClockCommands clocks, PlayersFights fights, UnsavedCampaigns unsaved,
                          TravelMaps travelMaps) {
        this.travelMaps = travelMaps;
        this.unsaved = unsaved;
        this.fights = fights;
        this.sessions = sessions;
        this.clocks = clocks;
        this.signals = signals;
        this.safetyCards = safetyCards;
        this.handouts = handouts;
        this.members = members;
        this.maps = maps;
        this.fog = fog;
        this.lights = lights;
        this.campaignStates = campaignStates;
        this.hitLocations = hitLocations;
        this.campaignStats = campaignStats;
        this.campaignSkills = campaignSkills;
        this.campaignGears = campaignGears;
        this.diceRolls = diceRolls;
        this.sheetLayouts = sheetLayouts;
        this.tokenCache = caches.tokens();
        this.caches = caches;
        this.fightLog = fightLog;
    }

    /**
     * The board as the caller sees it. With {@code asPlayers} the GM gets exactly what the players get, to check
     * what they can see; for players the flag changes nothing. The GM also gets the map {@code besides} (null for
     * none) when it is hidden from the players: as they would get it. {@code signedInUserId} is the user signed in on the
     * browser (null for nobody), whom an offer of the campaign may be for.
     */
    @Transactional(readOnly = true)
    public @NonNull BoardSnapshot snapshot(ParticipantPrincipal actor, @Nullable UUID signedInUserId,
                                           UUID sessionId, boolean asPlayers, UUID besides) {
        Authorization.requireMember(actor, sessionId);
        GameSession session = sessions.require(sessionId);
        boolean seesAll = actor.isGm() && !asPlayers;
        InitiativeRules initiative = session.getRules().initiativeOrDefault();
        // The GM gets every map; players only the revealed ones, and on those only what the fog lets through.
        // The fog is as last committed, and the rest as when this transaction first read it: so the fog of all of them
        // is read before the light of any, which may wait. Later it could show where a token was that has gone since.
        Map<GameMap, FogContext> known = new LinkedHashMap<>();
        maps.findBySessionIdOrderBySortOrder(sessionId).stream()
                .filter(map -> seesAll || map.isRevealed() || actor.isGm() && map.getId().equals(besides))
                .forEach(map -> known.put(map, seesAll ? FogContext.disabled() : fog.context(map.getId())));
        List<Lit> lit = known.entrySet().stream().map(map -> lit(map.getKey(), map.getValue())).toList();
        List<MapBoardDto> boards = lit.stream().map(map -> mapBoard(seesAll, map, initiative)).toList();
        if (!actor.isGm()) {
            boards.stream().filter(map -> map.combat() != null)
                    .forEach(map -> fights.loaded(sessionId, map.id(), map.combat()));
        }
        return new BoardSnapshot(
                session.getId(),
                session.getName(),
                actor.isGm() ? session.getJoinCode() : null,
                seesAll ? BoardSettings.settingsOf(session) : BoardSettings.settingsOf(session).forPlayers(),
                boards,
                members.participantDtos(session),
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
                session.getRules().fields(),
                handouts.visibleTo(actor, sessionId, asPlayers),
                session.getRules().resources(),
                session.getRules().rests(),
                signals.of(sessionId),
                safetyCards.visibleTo(actor, sessionId),
                clocks.visibleTo(actor, sessionId, asPlayers),
                actor.isGm() ? unsaved.since(sessionId) : null,
                members.offerFor(actor, signedInUserId, session));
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
        Lit lit = lit(map, fog.previewContext(map.getSessionId(), mapId, x, y, map.getDefaultVisionRadius()));
        return mapBoard(false, lit, sessions.require(sessionId).getRules().initiativeOrDefault());
    }

    /** A map, what the caller knows of it, and where its lights shine as far as they know. */
    private record Lit(GameMap map, FogContext known, List<GlowDto> glows) {
    }

    /**
     * The map with its light, which may have to wait for a thread that works it out (see {@link FogThreads}). So it
     * comes before anything that may ask the database, for all the maps there are: the transaction would keep its
     * connection while it waits, and there are few of those for everybody.
     */
    private Lit lit(GameMap map, FogContext known) {
        return new Lit(map, known, lights.glows(map, known));
    }

    /**
     * The map with what the caller knows of it, unless they {@code seesAll}: players get what the fog lets through
     * (walls and doors in explored areas). Secret doors they have not found yet are sent as plain walls.
     */
    private @NonNull MapBoardDto mapBoard(boolean seesAll, Lit lit, InitiativeRules initiative) {
        GameMap map = lit.map();
        FogContext known = lit.known();
        UUID mapId = map.getId();
        List<TokenDto> onMap = tokenCache.onMap(map.getSessionId(), mapId);
        CombatDto combat = CombatTracker.dto(map, onMap, initiative);
        List<WallDto> walls = caches.walls().onMap(map.getSessionId(), mapId);
        List<MapObjectDto> objects = caches.objects().onMap(map.getSessionId(), mapId);
        boolean timeHidden = !sessions.require(map.getSessionId()).getTime().playersSee();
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
                seesAll ? AreaDto.from(map.getNpcArea()) : null, // as MapDto.forPlayers
                seesAll ? AreaDto.from(map.getObjectArea()) : null,
                map.isDark(),
                map.getAmbientLight(),
                map.getAmbientSight(),
                map.isBakedLighting(),
                map.isHatching(),
                map.getHatchingColor(),
                map.getScale(),
                map.getTokenSnap(),
                map.getHighestAbove(),
                map.getDeepestBelow(),
                map.getGridShape(),
                map.isWallsStopTokens(),
                map.isWallsRouteTokens(),
                map.isExploreAlongWay(),
                map.getKind(),
                travelMaps.dto(map, seesAll),
                onMap.stream()
                        .filter(t -> seesAll || known.tokenVisible(t.type(), t.revealed(), t.x(), t.y(), t.size()))
                        .map(t -> seesAll ? t : t.redacted(map.isStateTurnsGmOnly(), timeHidden,
                                entry -> CombatDto.playersKnow(map.getCombat(), entry, onMap, known))).toList(),
                caches.strokes().onMap(map.getSessionId(), mapId).stream()
                        .filter(s -> known.strokeVisible(s.playerDrawn(), s.points()))
                        .toList(),
                walls.stream()
                        .map(w -> seesAll ? w : known.playerView(w, walls))
                        .filter(Objects::nonNull)
                        .toList(),
                caches.notes().onMap(map.getSessionId(), mapId).stream()
                        .filter(n -> seesAll || n.revealed())
                        .map(n -> seesAll ? n : n.redacted())
                        .toList(),
                objects.stream()
                        .filter(o -> seesAll || known.objectVisible(o))
                        .map(o -> seesAll ? o : o.forPlayers(objects))
                        .toList(),
                seesAll ? fog.context(mapId).toGmDto(walls) : known.toDto(),
                lit.glows(),
                caches.floors().onMap(map.getSessionId(), mapId).stream()
                        .filter(f -> seesAll || known.floorVisible(f))
                        .toList(),
                combat == null || seesAll ? combat : combat.forPlayers(known),
                combat == null ? List.of() : fightLog.lines(map.getSessionId(), mapId, seesAll));
    }
}
