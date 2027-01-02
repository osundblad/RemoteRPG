package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.BackgroundDesign;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.CampaignCreature;
import se.eris.rrpg.remoterpg.domain.Handout;
import se.eris.rrpg.remoterpg.domain.MapFloor;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TravelMap;
import se.eris.rrpg.remoterpg.domain.TravelParty;
import se.eris.rrpg.remoterpg.domain.TravelPicture;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.FloorDto;
import se.eris.rrpg.remoterpg.dto.MapDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.PictureUse;
import se.eris.rrpg.remoterpg.dto.TravelChange;
import se.eris.rrpg.remoterpg.dto.TravelPartyDto;
import se.eris.rrpg.remoterpg.repository.BackgroundDesignRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.CampaignCreatureRepository;
import se.eris.rrpg.remoterpg.repository.HandoutRepository;
import se.eris.rrpg.remoterpg.repository.MapFloorRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.TravelMapRepository;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Everything of a campaign that shows one of its pictures by its id: the maps' backgrounds, the tokens, the objects (and
 * their overhead pictures), the floors, the party on the
 * travel maps and what those are painted over, the handouts, the creature library and the campaign's own picture; and the
 * background designs, which keep the picture they made last. None of these has a foreign key to the picture, so this
 * is the one place that knows them all: whether a picture is still used, before it is deleted, which things show each
 * picture, for the Pictures page, and pointing them all at another picture, when duplicates are merged. Maps, tokens,
 * objects and floors are read from the play state, as the transaction sees it (the tokens', objects' and floors' rows
 * reach the database up to half a minute later).
 */
@Service
@Transactional
public class ImageReferences {

    private final GameMapRepository maps;
    private final TokenRepository tokens;
    private final MapObjectRepository objects;
    private final MapFloorRepository floors;
    private final BackgroundDesignRepository designs;
    private final GameSessionRepository sessions;
    private final HandoutRepository handouts;
    private final HandoutCommands handoutCommands;
    private final CampaignCreatureRepository creatures;
    /** The travel maps, which may be painted over a picture, and on which the parties may have one. */
    private final TravelMapRepository lands;
    private final KnownPictures known;
    private final TokenCache tokenCache;
    /** Whose the PCs of the travel maps' parties are, for what the players are told of those. */
    private final PartyPlayers partyPlayers;

    public ImageReferences(GameMapRepository maps, TokenRepository tokens, MapObjectRepository objects,
                           MapFloorRepository floors, BackgroundDesignRepository designs,
                           GameSessionRepository sessions, HandoutRepository handouts,
                           HandoutCommands handoutCommands, CampaignCreatureRepository creatures,
                           TravelMapRepository lands, KnownPictures known, TokenCache tokenCache,
                           PartyPlayers partyPlayers) {
        this.tokenCache = tokenCache;
        this.partyPlayers = partyPlayers;
        this.known = known;
        this.lands = lands;
        this.creatures = creatures;
        this.handouts = handouts;
        this.handoutCommands = handoutCommands;
        this.maps = maps;
        this.tokens = tokens;
        this.objects = objects;
        this.floors = floors;
        this.designs = designs;
        this.sessions = sessions;
    }

    /** What of a campaign shows a picture, by kind. */
    public record Uses(long maps, long tokens, long objects, long floors, long handouts, long creatures,
                       long travelMaps, boolean campaign) {

        /**
         * Counted from the things that show the picture: an object showing it twice (also over the tokens) once,
         * and a travel map (as the party's and as what it is painted over).
         */
        static @NonNull Uses of(List<PictureUse> uses) {
            return new Uses(
                    count(uses, PictureUse.Kind.BACKGROUND),
                    count(uses, PictureUse.Kind.TOKEN),
                    uses.stream().filter(use -> use.kind() == PictureUse.Kind.OBJECT
                            || use.kind() == PictureUse.Kind.OVERHEAD).map(PictureUse::id).distinct().count(),
                    count(uses, PictureUse.Kind.FLOOR),
                    count(uses, PictureUse.Kind.HANDOUT),
                    count(uses, PictureUse.Kind.CREATURE),
                    uses.stream().filter(use -> use.kind() == PictureUse.Kind.PARTY
                            || use.kind() == PictureUse.Kind.PAINTED_OVER).map(PictureUse::id).distinct().count(),
                    count(uses, PictureUse.Kind.CAMPAIGN) > 0);
        }

        private static long count(List<PictureUse> uses, PictureUse.Kind kind) {
            return uses.stream().filter(use -> use.kind() == kind).count();
        }

        /** Whether anything shows it. */
        public boolean any() {
            return maps + tokens + objects + floors + handouts + creatures + travelMaps > 0 || campaign;
        }

        /**
         * Why the picture cannot be deleted, as "Used by 1 map and 2 tokens: change or delete them first", "Used by 1
         * floor: change or delete it first", or "Used as the campaign's picture: choose another first".
         */
        public @NonNull String message() {
            List<String> parts = new ArrayList<>();
            count(parts, maps, "map");
            count(parts, tokens, "token");
            count(parts, objects, "object");
            count(parts, floors, "floor");
            count(parts, handouts, "handout");
            count(parts, creatures, "library creature");
            count(parts, travelMaps, "travel map");
            if (parts.isEmpty()) {
                return "Used as the campaign's picture: choose another first";
            }
            if (campaign) {
                parts.add("as the campaign's picture");
            }
            String what = parts.size() == 1 ? parts.getFirst()
                    : String.join(", ", parts.subList(0, parts.size() - 1)) + " and " + parts.getLast();
            boolean one = maps + tokens + objects + floors + handouts + creatures + travelMaps + (campaign ? 1 : 0) == 1;
            return "Used by " + what + ": change or delete " + (one ? "it" : "them") + " first";
        }

        private static void count(List<String> parts, long count, String kind) {
            if (count > 0) {
                parts.add(count + " " + kind + (count == 1 ? "" : "s"));
            }
        }
    }

    /** What of the campaign shows the picture now, as the transaction sees it (which takes the campaign's turn). */
    public Uses uses(UUID sessionId, UUID imageId) {
        return Uses.of(all(sessionId).getOrDefault(imageId, List.of()));
    }

    /**
     * Whether the picture is the GMs' alone: one a travel map is painted over, or any map's background, also one not used
     * any more, while neither a map the players have been shown nor anything else the player may see shows it. A player's
     * token does not show them the background of a hidden map: they may have given it the picture while the map was shown.
     * One whose type changes meanwhile, or that another takes the place of, may be the GMs' too, as its type and the maps
     * may not be of the same state: what shows it, which is of one state with the maps, then tells.
     */
    @Transactional(readOnly = true)
    public boolean hiddenFrom(UUID playerId, UUID sessionId, UUID imageId) {
        long change = known.lastChange(imageId); // before anything is read
        List<GameMap> using = maps.findBySessionIdAndMapImageId(sessionId, imageId);
        if (using.stream().anyMatch(GameMap::isRevealed)) {
            return false;
        }
        // Asked for every picture a player loads: what shows it is looked for only when it may be the GMs'
        boolean gms = !using.isEmpty() || lands.isPaintedOver(sessionId, imageId)
                || known.isBackground(sessionId, imageId);
        boolean changed = change < 0 || known.lastChange(imageId) != change; // once its type has been read
        return (gms || changed) && !shownTo(playerId, sessionId, imageId, using.isEmpty());
    }

    /**
     * Whether a player may give their token the picture: it was stored for one, and is neither a map's background nor one a
     * travel map is painted over. Any other is the GMs' to show.
     */
    @Transactional(readOnly = true)
    public boolean isForTokens(UUID sessionId, UUID imageId) {
        return known.isForTokens(sessionId, imageId) && !isUnderAMap(sessionId, imageId);
    }

    /** Whether the picture is a map's background, or one a travel map is painted over. */
    @Transactional(readOnly = true)
    public boolean isUnderAMap(UUID sessionId, UUID imageId) {
        return !maps.findBySessionIdAndMapImageId(sessionId, imageId).isEmpty()
                || lands.isPaintedOver(sessionId, imageId);
    }

    /** The pictures of the PCs on the maps the players have been shown: all of them know that the campaign has those. */
    @Transactional(readOnly = true)
    public Set<UUID> ofShownPcs(UUID sessionId) {
        Set<UUID> shown = maps.findBySessionIdOrderBySortOrder(sessionId).stream().filter(GameMap::isRevealed)
                .map(GameMap::getId).collect(Collectors.toSet());
        return tokens.findAllBySessionId(sessionId).stream()
                .filter(token -> token.getType() == TokenType.PC && shown.contains(token.getMapId()))
                .map(Token::getImageId).filter(Objects::nonNull).collect(Collectors.toSet());
    }

    /**
     * Whether something other than a map's background shows the picture to the player, wherever there may be fog; a PC
     * only when {@code alsoPcs}.
     */
    private boolean shownTo(UUID playerId, UUID sessionId, UUID imageId, boolean alsoPcs) {
        List<GameMap> shown = maps.findBySessionIdOrderBySortOrder(sessionId).stream().filter(GameMap::isRevealed)
                .toList();
        Set<UUID> shownIds = shown.stream().map(GameMap::getId).collect(Collectors.toSet());
        return imageId.equals(sessions.require(sessionId).getRules().campaignImageId())
                || floors.findAllBySessionId(sessionId).stream().anyMatch(floor -> imageId.equals(floor.getImageId())
                && shownIds.contains(floor.getMapId()))
                || tokens.findAllBySessionId(sessionId).stream().anyMatch(token -> imageId.equals(token.getImageId())
                && (token.getType() == TokenType.PC ? alsoPcs : token.isRevealed()) && shownIds.contains(token.getMapId()))
                || objects.findAllBySessionId(sessionId).stream().anyMatch(object -> object.isRevealed()
                && (imageId.equals(object.getImageId()) || imageId.equals(object.getOverheadImageId()))
                && shownIds.contains(object.getMapId()))
                || handouts.findBySessionId(sessionId).stream().anyMatch(handout -> imageId.equals(handout.getImageId())
                && handout.isFor(playerId))
                // Last, as it copies the travel maps' land
                || shown.stream().flatMap(map -> land(map).stream()).flatMap(land -> land.getParties().stream())
                .anyMatch(party -> !party.hidden() && imageId.equals(party.imageId()));
    }

    /**
     * Everything of the campaign that shows one of its pictures, by the picture's id (a picture nothing shows is not
     * there), as the transaction sees it: in the order of the maps (a background before what is on the map), then the
     * handouts, the library's creatures and the campaign's picture.
     */
    public Map<UUID, List<PictureUse>> all(UUID sessionId) {
        GameSession session = sessions.require(sessionId);
        List<GameMap> mapList = maps.findBySessionIdOrderBySortOrder(sessionId);
        Map<UUID, GameMap> mapsById = mapList.stream().collect(Collectors.toMap(GameMap::getId, Function.identity()));
        Map<UUID, List<PictureUse>> all = new HashMap<>();
        for (GameMap map : mapList) {
            add(all, map.getMapImageId(), onMap(PictureUse.Kind.BACKGROUND, map.getId(), map.getName(), map));
            land(map).ifPresent(land -> {
                land.getParties().forEach(party -> add(all, party.imageId(),
                        onMap(PictureUse.Kind.PARTY, map.getId(), party.name(), map)));
                if (land.getPicture() != null) {
                    add(all, land.getPicture().imageId(),
                            onMap(PictureUse.Kind.PAINTED_OVER, map.getId(), map.getName(), map));
                }
            });
        }
        for (Token token : tokens.findAllBySessionId(sessionId)) {
            add(all, token.getImageId(),
                    onMap(PictureUse.Kind.TOKEN, token.getId(), token.getLabel(), mapsById.get(token.getMapId())));
        }
        for (MapObject object : objects.findAllBySessionId(sessionId)) {
            GameMap map = mapsById.get(object.getMapId());
            add(all, object.getImageId(), onMap(PictureUse.Kind.OBJECT, object.getId(), object.getName(), map));
            add(all, object.getOverheadImageId(),
                    onMap(PictureUse.Kind.OVERHEAD, object.getId(), object.getName(), map));
        }
        for (MapFloor floor : floors.findAllBySessionId(sessionId)) {
            add(all, floor.getImageId(),
                    onMap(PictureUse.Kind.FLOOR, floor.getId(), floor.getName(), mapsById.get(floor.getMapId())));
        }
        for (Handout handout : handouts.findBySessionId(sessionId)) {
            add(all, handout.getImageId(),
                    new PictureUse(PictureUse.Kind.HANDOUT, handout.getId(), handout.getTitle(), null, null, false));
        }
        for (CampaignCreature creature : creatures.findBySessionId(sessionId)) {
            add(all, creature.getImageId(),
                    new PictureUse(PictureUse.Kind.CREATURE, creature.getId(), creature.getName(), null, null, false));
        }
        add(all, session.getRules().campaignImageId(),
                new PictureUse(PictureUse.Kind.CAMPAIGN, null, null, null, null, false));
        Map<UUID, Integer> mapOrder = new HashMap<>();
        for (GameMap map : mapList) {
            mapOrder.put(map.getId(), mapOrder.size());
        }
        Comparator<PictureUse> order = Comparator
                .comparing((PictureUse use) -> use.mapId() == null ? Integer.MAX_VALUE
                        : mapOrder.getOrDefault(use.mapId(), Integer.MAX_VALUE - 1))
                .thenComparing(PictureUse::kind);
        all.values().forEach(uses -> uses.sort(order));
        return all;
    }

    /** A thing on a map that shows a picture; with no map known when its map is not the campaign's. */
    private static @NonNull PictureUse onMap(PictureUse.Kind kind, UUID id, String name, @Nullable GameMap map) {
        return map == null ? new PictureUse(kind, id, name, null, null, false)
                : new PictureUse(kind, id, name, map.getId(), map.getName(), !map.isRevealed());
    }

    private static void add(Map<UUID, List<PictureUse>> all, @Nullable UUID imageId, PictureUse use) {
        if (imageId != null) {
            all.computeIfAbsent(imageId, id -> new ArrayList<>()).add(use);
        }
    }

    /**
     * Lets go of a picture about to be deleted, which nothing {@link #uses} shows: the background designs that made it
     * last no longer know their picture (as one whose picture was not brought in with its map).
     */
    public void release(UUID sessionId, UUID imageId) {
        for (BackgroundDesign design : designsOf(sessionId)) {
            if (imageId.equals(design.getImageId())) {
                design.setImageId(null);
            }
        }
    }

    /**
     * Points everything of the campaign that shows one of the pictures {@code replaced} maps at the one it maps it to.
     * Returns what to tell the campaign's viewers, as an open board keeps showing the old picture, which may be gone,
     * until it is told: each map, token, object, floor and handout with a new picture as it is now, what changed on the
     * travel maps, and the settings when the campaign's picture changed. No picture decides who sees a thing, so the
     * players hear nothing of what they do not see.
     */
    public List<BoardEvent> replace(UUID sessionId, Map<UUID, UUID> replaced) {
        List<BoardEvent> events = new ArrayList<>();
        for (GameMap map : maps.findBySessionIdOrderBySortOrder(sessionId)) {
            UUID to = to(replaced, map.getMapImageId());
            if (to != null) {
                map.setMapImageId(to);
                events.add(BoardEvent.mapUpdated(MapDto.from(map)));
            }
            land(map).map(land -> replaceOn(land, replaced)).ifPresent(events::add);
        }
        Map<UUID, UUID> mapOfToken = new HashMap<>();
        for (Token token : tokens.findAllBySessionId(sessionId)) {
            UUID to = to(replaced, token.getImageId());
            if (to != null) {
                token.setImageId(to);
                mapOfToken.put(tokens.save(token).getId(), token.getMapId());
            }
        }
        if (!mapOfToken.isEmpty()) {
            // Read all at once when every one is changed: after a change, reading one costs as much as reading all.
            tokenCache.all(sessionId).stream().filter(token -> mapOfToken.containsKey(token.id()))
                    .forEach(token -> events.add(BoardEvent.tokenUpdated(mapOfToken.get(token.id()), token)));
        }
        for (MapObject object : objects.findAllBySessionId(sessionId)) {
            UUID to = to(replaced, object.getImageId());
            UUID overheadTo = to(replaced, object.getOverheadImageId());
            if (to != null) {
                object.setImageId(to);
            }
            if (overheadTo != null) {
                object.setOverheadImageId(overheadTo);
            }
            if (to != null || overheadTo != null) {
                events.add(BoardEvent.objectUpdated(object.getMapId(), MapObjectDto.from(objects.save(object)), false));
            }
        }
        for (MapFloor floor : floors.findAllBySessionId(sessionId)) {
            UUID to = to(replaced, floor.getImageId());
            if (to != null) {
                floor.setImageId(to);
                events.add(BoardEvent.floorUpdated(floor.getMapId(), FloorDto.from(floors.save(floor)), false));
            }
        }
        for (BackgroundDesign design : designsOf(sessionId)) {
            UUID to = to(replaced, design.getImageId());
            if (to != null) {
                design.setImageId(to);
            }
        }
        for (Handout handout : handouts.findBySessionId(sessionId)) {
            UUID to = to(replaced, handout.getImageId());
            if (to != null) {
                handout.setImageId(to);
                events.add(handoutCommands.changed(handouts.save(handout), handoutCommands.readers(handout)));
            }
        }
        for (CampaignCreature creature : creatures.findBySessionId(sessionId)) {
            UUID to = to(replaced, creature.getImageId());
            if (to != null) {
                creature.setImageId(to);
                creatures.save(creature);
            }
        }
        GameSession session = sessions.require(sessionId);
        UUID campaignTo = to(replaced, session.getRules().campaignImageId());
        if (campaignTo != null) {
            session.setRules(session.getRules().withCampaignImageId(campaignTo));
            sessions.save(session);
            events.add(BoardEvent.settingsChanged(BoardSettings.settingsOf(session)));
        }
        return events;
    }

    /**
     * Points a travel map's parties, and what it is painted over, at the new pictures. Returns what to tell of it: the
     * GMs all of that, the players the parties they know of; null when nothing of it showed one of them.
     */
    private @Nullable BoardEvent replaceOn(TravelMap land, Map<UUID, UUID> replaced) {
        PartyPlayers.InParties people = partyPlayers.of(land);
        TravelKnowledge before = TravelKnowledge.ofParties(land, people);
        List<TravelPartyDto> parties = new ArrayList<>();
        for (TravelParty party : land.getParties()) {
            UUID to = to(replaced, party.imageId());
            if (to != null) {
                TravelParty changed = party.withImageId(to);
                land.put(changed);
                parties.add(TravelPartyDto.from(changed));
            }
        }
        TravelPicture picture = land.getPicture();
        UUID pictureTo = picture == null ? null : to(replaced, picture.imageId());
        TravelPicture shown = pictureTo == null ? null : picture.showing(pictureTo);
        if (shown != null) {
            land.setPicture(shown);
        }
        if (parties.isEmpty() && shown == null) {
            return null;
        }
        lands.save(land);
        return TravelMaps.changed(land.getMapId(),
                TravelChange.builder().parties(parties.isEmpty() ? null : parties).picture(shown).build(),
                TravelKnowledge.ofParties(land, people).since(before).build());
    }

    /** The picture {@code replaced} maps {@code imageId} to; {@code imageId} itself (or none) when it maps it nowhere. */
    static @Nullable UUID replacing(Map<UUID, UUID> replaced, @Nullable UUID imageId) {
        return imageId == null ? null : replaced.getOrDefault(imageId, imageId);
    }

    /** The picture {@code replaced} maps {@code imageId} to; null when it maps it nowhere. */
    private static @Nullable UUID to(Map<UUID, UUID> replaced, @Nullable UUID imageId) {
        return imageId == null ? null : replaced.get(imageId);
    }

    /** What is on a travel map; empty for another. */
    private Optional<TravelMap> land(GameMap map) {
        return map.isTravel() ? lands.findById(map.getId()) : Optional.empty();
    }

    /** The background designs of the campaign's maps. */
    private List<BackgroundDesign> designsOf(UUID sessionId) {
        return designs.findAllById(maps.findBySessionIdOrderBySortOrder(sessionId).stream().map(GameMap::getId)
                .toList());
    }
}
