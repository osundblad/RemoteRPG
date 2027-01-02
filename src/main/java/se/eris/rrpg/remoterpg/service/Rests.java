package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Resource;
import se.eris.rrpg.remoterpg.domain.ResourceValue;
import se.eris.rrpg.remoterpg.domain.Rest;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.RestDto;
import se.eris.rrpg.remoterpg.dto.RestRequest;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.Supplier;

/**
 * The rests the GM gives the PCs on a map ({@link Rest}): each brings back the resources that come back with it or with
 * a rest before it in the campaign's list (fills them, or empties those that count up), and heals the PCs fully when
 * one of those rests heals. While the campaign keeps its in-game time, a rest with a length moves it on by as much
 * ({@link TimeKeeper}), also when it brings nothing back. What the PCs had before is kept for {@link #KEEP}, in memory
 * (lost at a restart), so that the GM can take a rest back, and its time with it.
 */
@Service
@Transactional
public class Rests {

    /** How long a rest can be taken back. */
    static final Duration KEEP = Duration.ofMinutes(30);
    /** How many rests of a campaign can be taken back, the latest. */
    static final int KEPT = 20;

    private final CharacterSheetRepository sheets;
    private final GameMapRepository maps;
    private final SheetCampaigns campaigns;
    private final SheetProjection projection;
    private final TravelParties parties;
    private final TimeKeeper time;
    private final PartyNames names;
    private final Clock clock;
    private final ConcurrentMap<UUID, Deque<Given>> given = new ConcurrentHashMap<>();

    @Autowired
    public Rests(CharacterSheetRepository sheets, GameMapRepository maps, SheetCampaigns campaigns,
                 SheetProjection projection, TravelParties parties, TimeKeeper time, PartyNames names) {
        this(sheets, maps, campaigns, projection, parties, time, names, Clock.systemUTC());
    }

    Rests(CharacterSheetRepository sheets, GameMapRepository maps, SheetCampaigns campaigns,
          SheetProjection projection, TravelParties parties, TimeKeeper time, PartyNames names, Clock clock) {
        this.names = names;
        this.sheets = sheets;
        this.maps = maps;
        this.campaigns = campaigns;
        this.projection = projection;
        this.parties = parties;
        this.time = time;
        this.clock = clock;
    }

    /**
     * What a rest did: the rest as the GM gets it, the sheets it changed, the PCs it was for as the Dice log's line
     * names them ({@link PartyNames}), how it moved the in-game time (null: it did not), and what the boards are told of the
     * parties of a travel map, which it may leave behind.
     */
    public record Done(RestDto rest, List<CharacterSheets.Change> changes, List<RollDto.PcRoll> pcs,
                       TimeKeeper.Moved time, List<BoardEvent> parties) {
    }

    /**
     * What taking a rest back did: the sheets it changed, the events of the in-game time and the parties going back, and the id of the
     * time's line in the Dice log (null: the rest did not move it).
     */
    public record Undone(List<CharacterSheets.Change> changes, List<BoardEvent> events, UUID timeId) {
    }

    /** What a rest changed on a sheet: its values before and after. */
    private record Step(Values before, Values after) {
    }

    /**
     * A rest that can be taken back, when it was given, what it changed by character, and its move of the in-game time
     * (null: none), and how that passed for the parties of a travel map (null: on another map, or no time passed).
     */
    private record Given(UUID id, Instant at, Map<UUID, Step> steps, UUID timeId, TravelParties.@Nullable Spent spent) {
    }

    /** What a rest changes on a sheet: how much it has of each resource, and its current HP. */
    private record Values(Map<UUID, ResourceValue> resources, Integer total, Map<UUID, Integer> locations) {

        static @NonNull Values of(CharacterSheet sheet) {
            Map<UUID, Integer> locations = new LinkedHashMap<>();
            sheet.getLocations().forEach(l -> locations.put(l.getLocationId(), l.getCurrentHp()));
            return new Values(Map.copyOf(sheet.getResources()), sheet.getTotalHpCurrent(), locations);
        }
    }

    /**
     * Gives the PCs on a map, or on a travel map a party's (see {@link TravelParties#restingWith}), one of the campaign's
     * rests, by name (ignoring case): one character once, however many of its tokens are there.
     *
     * @throws org.springframework.web.server.ResponseStatusException 400 when the campaign has no such rest, the rest
     *                                                                brings nothing back and takes no in-game time, or
     *                                                                the map has no PCs and it takes none; 404
     *                                                                for a map not in the campaign; 409 during a fight
     *                                                                on it
     */
    public @NonNull Done rest(ParticipantPrincipal actor, UUID sessionId, RestRequest request) {
        Authorization.requireGm(actor, sessionId);
        if (request == null || request.rest() == null || request.mapId() == null) {
            throw Errors.badRequest("Choose a rest and a map");
        }
        GameMap map = maps.findByIdAndSessionId(request.mapId(), sessionId)
                .orElseThrow(() -> Errors.notFound("Map not found"));
        if (map.getCombat() != null) {
            throw Errors.conflict("Not during a fight: end the fight first");
        }
        SheetCampaign campaign = campaigns.load(sessionId);
        CampaignRules rules = campaign.rules();
        List<Rest> rests = rules.rests();
        int index = -1;
        for (int i = 0; i < rests.size(); i++) {
            if (rests.get(i).name().equalsIgnoreCase(request.rest().strip())) {
                index = i;
            }
        }
        if (index < 0) {
            throw Errors.badRequest("The campaign has no rest called " + request.rest());
        }
        Rest rest = rests.get(index);
        Set<String> covered = new HashSet<>();
        rests.subList(0, index + 1).forEach(r -> covered.add(r.name().toLowerCase(Locale.ROOT)));
        boolean heals = rests.subList(0, index + 1).stream().anyMatch(Rest::heals);
        List<Resource> back = rules.resources().stream()
                .filter(r -> r.rest() != null && covered.contains(r.rest().toLowerCase(Locale.ROOT))).toList();
        long seconds = time.restSeconds(sessionId, rest.name());
        if (back.isEmpty() && !heals && seconds == 0) {
            throw Errors.badRequest(rest.name() + " brings nothing back: no resource comes back with it, and it heals"
                    + " nobody");
        }
        List<TokenDto> pcs = parties.restingWith(map, request.partyId());
        if (pcs.isEmpty() && seconds == 0) {
            throw Errors.badRequest(map.isTravel() ? "The party has nobody to rest" : "There are no PCs on this map");
        }
        List<CharacterSheet> changed = new ArrayList<>();
        Map<UUID, Step> steps = new HashMap<>();
        for (TokenDto pc : pcs) {
            // a PC without a sheet has what each resource starts with, and no hit points to heal
            Optional<CharacterSheet> found = sheets.findIn(sessionId, pc.characterId());
            if (found.isEmpty()) {
                continue;
            }
            CharacterSheet sheet = found.get();
            Values before = Values.of(sheet);
            refill(campaign, sheet, back, pc.type() == TokenType.PC);
            if (heals) {
                heal(sheet);
            }
            Values after = Values.of(sheet);
            if (!after.equals(before)) {
                changed.add(sheets.save(sheet));
                steps.put(pc.characterId(), new Step(before, after));
            }
        }
        List<CharacterSheets.Change> changes = projection.changeAll(campaign, changed);
        TravelParties.Spent spent = map.isTravel() && seconds != 0 ? parties.spend(map, request.partyId(), seconds) : null;
        TimeKeeper.Moved moved = time.pass(sessionId, spent == null ? seconds : spent.passed(), true);
        UUID id = UUID.randomUUID();
        keep(sessionId, new Given(id, clock.instant(), Map.copyOf(steps), moved == null ? null : moved.id(),
                spent));
        RestDto done = new RestDto(id, rest.name(), pcs.stream().map(TokenDto::label).toList(),
                moved == null ? null : moved.from(), moved == null ? null : moved.to());
        return new Done(done, changes, names.inLog(map, pcs), moved,
                spent == null ? List.of() : spent.events());
    }

    /**
     * Takes back a rest (GM): puts back what each sheet had before it, of what is still as the rest left it, and the
     * in-game time it moved on, with the lights that went out meanwhile.
     *
     * @throws org.springframework.web.server.ResponseStatusException 404 when the rest can no longer be taken back
     */
    public @NonNull Undone undo(ParticipantPrincipal actor, UUID sessionId, UUID id) {
        Authorization.requireGm(actor, sessionId);
        Given rest = take(sessionId, id);
        if (rest == null) {
            throw Errors.notFound("Too late to take the rest back");
        }
        SheetCampaign campaign = campaigns.load(sessionId);
        List<CharacterSheet> changed = new ArrayList<>();
        rest.steps().forEach((characterId, step) -> sheets.findIn(sessionId, characterId).ifPresent(sheet -> {
            if (putBack(sheet, step)) {
                changed.add(sheets.save(sheet));
            }
        }));
        List<CharacterSheets.Change> changes = projection.changeAll(campaign, changed);
        List<BoardEvent> events = new ArrayList<>(rest.spent() == null ? List.of() : parties.takeBack(rest.spent()));
        List<BoardEvent> timeBack = rest.timeId() == null ? null : time.takeBack(sessionId, rest.timeId());
        if (timeBack != null) {
            events.addAll(timeBack);
        }
        return new Undone(changes, events, timeBack == null ? null : rest.timeId());
    }

    /** Brings back the resources on the sheet: those it has, as a PC's or an NPC's, with a maximum to fill to, or emptied. */
    private static void refill(SheetCampaign campaign, CharacterSheet sheet, List<Resource> back, boolean pc) {
        Map<UUID, ResourceValue> values = new HashMap<>(sheet.getResources());
        Supplier<VariableContext> variables = () -> DerivedValues.variables(campaign.stats(),
                campaign.rules().fields(), sheet);
        for (Resource resource : back) {
            if (!SheetResources.has(resource, sheet, pc)) {
                continue;
            }
            Integer max = SheetResources.maxOf(resource, sheet, variables).value();
            if (max == null && !resource.restEmpties()) {
                continue;
            }
            values.compute(resource.id(), (k, kept) -> new ResourceValue(resource.startOf(max),
                    kept == null ? null : kept.max()));
        }
        sheet.setResources(values);
    }

    /** Puts every hit point back: Total HP and each hit location at its max. */
    private static void heal(CharacterSheet sheet) {
        if (sheet.getTotalHpMax() != null) {
            sheet.setTotalHpCurrent(sheet.getTotalHpMax());
        }
        sheet.getLocations().forEach(l -> l.setCurrentHp(l.getMaxHp()));
    }

    /** Puts back what the rest changed and is still as it left it; whether anything was. */
    private static boolean putBack(CharacterSheet sheet, Step step) {
        Values now = Values.of(sheet);
        Map<UUID, ResourceValue> values = new HashMap<>(sheet.getResources());
        boolean changed = false;
        for (Map.Entry<UUID, ResourceValue> after : step.after().resources().entrySet()) {
            UUID id = after.getKey();
            ResourceValue before = step.before().resources().get(id);
            if (Objects.equals(now.resources().get(id), after.getValue()) && !Objects.equals(before, after.getValue())) {
                if (before == null) {
                    values.remove(id);
                } else {
                    values.put(id, before);
                }
                changed = true;
            }
        }
        sheet.setResources(values);
        if (step.before().total() != null && Objects.equals(now.total(), step.after().total())
                && !Objects.equals(step.before().total(), step.after().total())) {
            sheet.setTotalHpCurrent(step.before().total());
            changed = true;
        }
        for (CharacterSheet.LocationHp location : sheet.getLocations()) {
            Integer before = step.before().locations().get(location.getLocationId());
            Integer after = step.after().locations().get(location.getLocationId());
            if (before != null && !before.equals(after) && Objects.equals(location.getCurrentHp(), after)) {
                location.setCurrentHp(before);
                changed = true;
            }
        }
        return changed;
    }

    private void keep(UUID sessionId, Given rest) {
        Deque<Given> kept = given.computeIfAbsent(sessionId, _ -> new ArrayDeque<>());
        synchronized (kept) {
            kept.addLast(rest);
            while (kept.size() > KEPT) {
                kept.removeFirst();
            }
        }
    }

    /** The rest with this id, no longer kept; null when there is none, or it is too old. */
    private @Nullable Given take(UUID sessionId, @Nullable UUID id) {
        Deque<Given> kept = given.get(sessionId);
        if (kept == null || id == null) {
            return null;
        }
        synchronized (kept) {
            Instant oldest = clock.instant().minus(KEEP);
            kept.removeIf(r -> r.at().isBefore(oldest));
            Given rest = kept.stream().filter(r -> r.id().equals(id)).findFirst().orElse(null);
            if (rest != null) {
                kept.remove(rest);
            }
            return rest;
        }
    }

    /** Forgets the rests of a deleted campaign. */
    public void forget(UUID sessionId) {
        given.remove(sessionId);
    }
}
