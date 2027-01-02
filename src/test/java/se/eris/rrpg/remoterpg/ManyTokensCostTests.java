package se.eris.rrpg.remoterpg;

import com.sun.management.ThreadMXBean;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameTime;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.Resource;
import se.eris.rrpg.remoterpg.domain.ResourceValue;
import se.eris.rrpg.remoterpg.domain.Rest;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenState;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TravelPartyKind;
import se.eris.rrpg.remoterpg.domain.TravelTerrain;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignStateDto;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.NewTravelMap;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.ResourcesRequest;
import se.eris.rrpg.remoterpg.dto.RestRequest;
import se.eris.rrpg.remoterpg.dto.SetResourceRequest;
import se.eris.rrpg.remoterpg.dto.TimeMove;
import se.eris.rrpg.remoterpg.dto.TravelPartyDto;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatesRequest;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignResources;
import se.eris.rrpg.remoterpg.service.CampaignStates;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.Rests;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TimeKeeper;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TravelParties;
import se.eris.rrpg.remoterpg.service.TurnTracker;

import java.lang.management.ManagementFactory;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * What changes many tokens at once does not go through the campaign's other things again for every one of them: its cost
 * would grow with the square of how many they are. Measured in the memory the work takes, which is the same
 * however busy the computer is.
 */
@ApplicationTest
class ManyTokensCostTests {

    private static final int MANY = 1_600;
    /**
     * Several times what the change itself takes, as its commit may also write what waited of the campaign. Going through
     * all the others for each took 8 to 22 million.
     */
    private static final long BYTES_PER_TOKEN = 300_000;
    /** As above, for what goes through the campaign once or twice: once for each of twenty maps took 190,000 and up. */
    private static final long BYTES_PER_TOKEN_ACROSS_MAPS = 100_000;

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    GameMapRepository maps;
    @Autowired
    TokenRepository tokens;
    @Autowired
    CharacterSheetRepository sheets;
    @Autowired
    CampaignStates states;
    @Autowired
    TimeKeeper time;
    @Autowired
    TurnTracker turns;
    @Autowired
    CampaignResources resources;
    @Autowired
    GameSessionRepository sessionRepository;
    @Autowired
    Rests rests;
    @Autowired
    MapService gameMaps;
    @Autowired
    TravelParties parties;
    @Autowired
    CharacterSheets characterSheets;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    TransactionTemplate transactions;

    /** What changes every token of the campaign, or the sheet of every one's character. */
    private enum Work {
        LIGHTS_BURN_OUT, LIGHTS_ARE_LIT_AGAIN, A_STATE_IS_REMOVED, A_TURN_ENDS, RESOURCES_ARE_SAVED, THE_PCS_REST,
        A_REST_IS_TAKEN_BACK
    }

    @ParameterizedTest
    @EnumSource(Work.class)
    void aTokenAmongManyCostsNoMoreThanItself(Work work) {
        TestCampaign campaign = TestCampaign.create(sessions, snapshots, "Many tokens");
        UUID sessionId = campaign.sessionId();
        List<CampaignStateDto> list = states.list(sessionId);
        time.update(campaign.gm(), sessionId, GameTime.DEFAULT.withKept(true));
        long outAt = 9 * GameTime.HOUR;
        resources.update(campaign.gm(), sessionId, bennies(3));
        Resource bennies = sessionRepository.findById(sessionId).orElseThrow().getRules().resources().getFirst();
        transactions.executeWithoutResult(_ -> {
            GameMap map = maps.findById(campaign.mapId()).orElseThrow();
            map.setTurnsEnabled(true);
            map.setStatesEnabled(true);
            for (int i = 0; i < MANY; i++) {
                Token token = hero(sessionId, campaign.mapId(), i, bennies);
                token.setLight(new Light(4, "#ffaa33", 1, true, true, GameTime.HOUR, outAt, null));
                token.getStates().add(new TokenState(list.getFirst().id(), 5));
                tokens.save(token);
            }
        });
        TimeKeeper.Moved moved = work == Work.LIGHTS_ARE_LIT_AGAIN ? anHour(campaign) : null;
        UUID rest = work == Work.A_REST_IS_TAKEN_BACK ? rest(campaign).rest().undoId() : null;

        ThreadMXBean threads = (ThreadMXBean) ManagementFactory.getThreadMXBean();
        long before = threads.getCurrentThreadAllocatedBytes();
        List<BoardEvent> events = switch (work) {
            case LIGHTS_BURN_OUT -> anHour(campaign).events();
            case LIGHTS_ARE_LIT_AGAIN -> time.undo(campaign.gm(), sessionId, moved.id());
            case A_STATE_IS_REMOVED -> states.update(campaign.gm(), sessionId,
                    new UpdateCampaignStatesRequest(list.subList(1, list.size())));
            case A_TURN_ENDS -> turns.nextTurn(campaign.gm(), sessionId, campaign.mapId());
            case RESOURCES_ARE_SAVED -> ofTokens(resources.update(campaign.gm(), sessionId,
                    bennies(4)).sheets());
            case THE_PCS_REST -> ofTokens(rest(campaign).changes());
            case A_REST_IS_TAKEN_BACK -> ofTokens(rests.undo(campaign.gm(), sessionId, rest).changes());
        };
        long bytes = threads.getCurrentThreadAllocatedBytes() - before;

        assertThat(events).filteredOn(e -> e.type() == EventType.TOKEN_UPDATED).hasSize(MANY)
                .allSatisfy(e -> {
                    assertThat(e.token().description()).startsWith("Number ");
                    assertThat(e.token().resources()).hasSize(1);
                });
        assertThat(bytes / MANY).as("bytes for each token").isLessThan(BYTES_PER_TOKEN);
    }

    /** What asks about the campaign's tokens once for each of its maps, after it changed something. */
    private enum AcrossMaps { A_RESOURCE_OF_A_HIDDEN_PC, A_REST_ON_A_HIDDEN_MAP, A_PC_IS_DELETED }

    @ParameterizedTest
    @EnumSource(AcrossMaps.class)
    void theCampaignIsGoneThroughOnce_howeverManyMapsItHas(AcrossMaps work) {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Many maps", "Alice");
        UUID sessionId = campaign.sessionId();
        resources.update(campaign.gm(), sessionId, bennies(3));
        Resource bennies = sessionRepository.findById(sessionId).orElseThrow().getRules().resources().getFirst();
        List<UUID> travel = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            gameMaps.addMap(campaign.gm(), sessionId, new AddMapCommand("Board " + i, null));
            travel.add(gameMaps.addMap(campaign.gm(), sessionId, new AddMapCommand("Land " + i,
                    new NewTravelMap(8, 6, GridShape.HEX_POINTY, TravelTerrain.PLAIN, null))).mapId());
        }
        UUID crowded = gameMaps.addMap(campaign.gm(), sessionId, new AddMapCommand("Crowd", null)).mapId();
        Token hidden = transactions.execute(_ -> {
            maps.findBySessionIdOrderBySortOrder(sessionId)
                    .forEach(map -> map.setRevealed(!map.getId().equals(campaign.mapId())));
            for (int i = 0; i < MANY; i++) {
                hero(sessionId, crowded, i, bennies);
            }
            Token alices = hero(sessionId, campaign.mapId(), MANY, bennies);
            alices.setOwnerParticipantId(campaign.player().participantId());
            return tokens.save(alices);
        });
        travel.forEach(land -> assertThat(parties.add(campaign.gm(), sessionId, land, new TravelPartyDto(
                UUID.randomUUID(), TravelPartyKind.PLAYERS, null, "Scouts", null, false, null,
                List.of(hidden.getCharacterId()))).travelChange().parties())
                .anySatisfy(party -> assertThat(party.members()).containsExactly(hidden.getCharacterId())));

        ThreadMXBean threads = (ThreadMXBean) ManagementFactory.getThreadMXBean();
        long before = threads.getCurrentThreadAllocatedBytes();
        switch (work) {
            case A_RESOURCE_OF_A_HIDDEN_PC -> assertThat(characterSheets.setResource(campaign.gm(), sessionId,
                    hidden.getId(), new SetResourceRequest(bennies.id(), 2, null, null)).line()).isNotNull();
            case A_REST_ON_A_HIDDEN_MAP -> assertThat(rest(campaign).changes()).hasSize(1);
            case A_PC_IS_DELETED -> assertThat(tokenCommands.removeToken(campaign.gm(), sessionId, campaign.mapId(),
                    new RemoveTokenCommand(hidden.getId(), null)).type()).isEqualTo(EventType.TOKEN_REMOVED);
        }
        long bytes = threads.getCurrentThreadAllocatedBytes() - before;

        assertThat(bytes / MANY).as("bytes for each token").isLessThan(BYTES_PER_TOKEN_ACROSS_MAPS);
    }

    /** A PC with a sheet, which has one of the resource. */
    private Token hero(UUID sessionId, UUID mapId, int number, Resource resource) {
        Token token = new Token(sessionId, mapId, TokenType.PC, "Hero " + number, 10, 10, "#00ff00", null, null);
        CharacterSheet sheet = new CharacterSheet(token.getCharacterId(), sessionId);
        sheet.setDescription("Number " + number);
        sheet.setResources(Map.of(resource.id(), new ResourceValue(1, null)));
        sheets.save(sheet);
        return tokens.save(token);
    }

    /** A resource everybody sees, which comes back with a rest. */
    private static ResourcesRequest bennies(int max) {
        return new ResourcesRequest(List.of(new Resource(null, "Bennies", max, null, false, true, "Rest", false, true)),
                List.of(new Rest("Rest", false)));
    }

    private Rests.Done rest(TestCampaign campaign) {
        return rests.rest(campaign.gm(), campaign.sessionId(), new RestRequest("Rest", campaign.mapId(), null));
    }

    private static List<BoardEvent> ofTokens(List<CharacterSheets.Change> changes) {
        return changes.stream().flatMap(change -> change.tokens().stream()).toList();
    }

    private TimeKeeper.Moved anHour(TestCampaign campaign) {
        return time.move(campaign.gm(), campaign.sessionId(), new TimeMove(GameTime.HOUR, null));
    }
}
