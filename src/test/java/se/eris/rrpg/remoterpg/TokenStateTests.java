package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignStateDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetActedCommand;
import se.eris.rrpg.remoterpg.dto.SetTokenStateCommand;
import se.eris.rrpg.remoterpg.dto.StatesCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.TokenStateDto;
import se.eris.rrpg.remoterpg.dto.TurnsCommand;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatesRequest;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TurnTracker;
import se.eris.rrpg.remoterpg.service.CampaignStates;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** PC/NPC states: the campaign's list, and the states tokens are in on maps that use them. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class TokenStateTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    TurnTracker turnTracker;
    @Autowired
    CampaignStates campaignStates;
    @Autowired
    PlayerFilter filter;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    ParticipantPrincipal otherPlayer;
    UUID sessionId;
    UUID mapId;
    UUID hero;
    UUID orc;
    CampaignStateDto stunned;
    CampaignStateDto dead;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("States", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo p = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);
        SessionInfo q = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Bob", null)).info();
        otherPlayer = new ParticipantPrincipal(q.participantId(), sessionId, Role.PLAYER);
        hero = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.PC, "Hero", null, 35, 35,
                "#ff0000", player.participantId(), null)).token().id();
        orc = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Orc", null, 105, 35,
                "#00ff00", null, null)).token().id();
        List<CampaignStateDto> states = snapshots.snapshot(gm, sessionId).states();
        stunned = states.getFirst();
        dead = states.getLast();
    }

    private List<TokenStateDto> statesOf(UUID tokenId) {
        return snapshots.snapshot(gm, sessionId).maps().getFirst().tokens().stream()
                .filter(t -> t.id().equals(tokenId)).findFirst().map(TokenDto::states).orElseThrow();
    }

    private BoardEvent set(ParticipantPrincipal actor, UUID token, CampaignStateDto state, boolean on, Integer turns) {
        return turnTracker.setTokenState(actor, sessionId, mapId, new SetTokenStateCommand(token, state.id(), on, turns));
    }

    private void enable() {
        turnTracker.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(true, null));
    }

    @Test
    void aNewCampaignHasTheDefaultStates() {
        assertThat(snapshots.snapshot(player, sessionId).states())
                .extracting(CampaignStateDto::name, CampaignStateDto::icon, CampaignStateDto::hasDuration,
                        CampaignStateDto::mayAct)
                .containsExactly(
                        org.assertj.core.groups.Tuple.tuple("Stunned", "stunned", true, false),
                        org.assertj.core.groups.Tuple.tuple("Prone", "prone", true, true),
                        org.assertj.core.groups.Tuple.tuple("Blind", "blind", true, true),
                        org.assertj.core.groups.Tuple.tuple("Paralyzed", "paralyzed", true, false),
                        org.assertj.core.groups.Tuple.tuple("Disarmed", "disarmed", true, true),
                        org.assertj.core.groups.Tuple.tuple("Off balance", "off-balance", true, true),
                        org.assertj.core.groups.Tuple.tuple("Dead", "dead", false, false));
    }

    @Test
    void statesAreOffUntilTheGmTurnsThemOnForTheMap() {
        assertThat(snapshots.snapshot(gm, sessionId).maps().getFirst().statesEnabled()).isFalse();
        assertThatThrownBy(() -> set(gm, orc, stunned, true, null))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("not used");
        assertThatThrownBy(() -> turnTracker.setStatesEnabled(player, sessionId, mapId, new StatesCommand(true, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        enable();
        BoardEvent event = set(gm, orc, stunned, true, null);
        assertThat(event.type()).isEqualTo(EventType.TOKEN_UPDATED);
        assertThat(event.token().states()).containsExactly(new TokenStateDto(stunned.id(), null));
    }

    @Test
    void theGmSetsAnyTokensStatesAndPlayersOnlyTheirOwn() {
        enable();
        set(player, hero, stunned, true, null);
        assertThatThrownBy(() -> set(player, orc, stunned, true, null))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> set(otherPlayer, hero, dead, true, null))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        set(gm, hero, dead, true, null);
        assertThat(statesOf(hero)).extracting(TokenStateDto::stateId).containsExactly(stunned.id(), dead.id());

        set(player, hero, stunned, false, null);
        assertThat(statesOf(hero)).extracting(TokenStateDto::stateId).containsExactly(dead.id());
    }

    @Test
    void turnsNeedATimedStateAndTrackedTurns() {
        enable();
        assertThatThrownBy(() -> set(gm, orc, stunned, true, 2))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("not tracked");
        turnTracker.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
        assertThatThrownBy(() -> set(gm, orc, dead, true, 2))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("cannot last");
        assertThatThrownBy(() -> set(gm, orc, stunned, true, 0))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("between 1 and 99");
        assertThatThrownBy(() -> set(gm, orc, stunned, true, 100))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("between 1 and 99");

        set(gm, orc, stunned, true, 2);
        set(gm, orc, stunned, true, 5); // setting it again replaces the turns
        assertThat(statesOf(orc)).containsExactly(new TokenStateDto(stunned.id(), 5));
    }

    @Test
    void newTurnCountsTimedStatesDownAndClearsThoseThatRunOut() {
        enable();
        turnTracker.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
        set(gm, orc, stunned, true, 2);
        set(gm, orc, dead, true, null);
        set(gm, hero, stunned, true, null);

        List<BoardEvent> events = turnTracker.nextTurn(gm, sessionId, mapId);
        assertThat(events).filteredOn(e -> e.type() == EventType.TOKEN_UPDATED)
                .extracting(e -> e.token().id()).containsExactly(orc); // the hero's state lasts, and it stays acted
        assertThat(statesOf(orc)).containsExactly(new TokenStateDto(stunned.id(), 1), new TokenStateDto(dead.id(), null));

        turnTracker.nextTurn(gm, sessionId, mapId);
        assertThat(statesOf(orc)).containsExactly(new TokenStateDto(dead.id(), null));
        assertThat(statesOf(hero)).containsExactly(new TokenStateDto(stunned.id(), null));
    }

    private List<TokenStateDto> playerSees(UUID tokenId) {
        return snapshots.snapshot(player, sessionId).maps().getFirst().tokens().stream()
                .filter(t -> t.id().equals(tokenId)).findFirst().map(TokenDto::states).orElseThrow();
    }

    @Test
    void theTurnsLeftAreForTheGmOnlyUntilTheGmSharesThem() {
        enable();
        turnTracker.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
        assertThat(snapshots.snapshot(gm, sessionId).maps().getFirst().stateTurnsGmOnly()).isTrue();
        BoardEvent stunnedHero = set(gm, hero, stunned, true, 3);
        set(gm, hero, dead, true, null);

        assertThat(statesOf(hero)).contains(new TokenStateDto(stunned.id(), 3));
        assertThat(playerSees(hero)).containsExactly(new TokenStateDto(stunned.id(), null),
                new TokenStateDto(dead.id(), null));
        assertThat(filter.forPlayers(stunnedHero).token().states())
                .containsExactly(new TokenStateDto(stunned.id(), null));
        assertThatThrownBy(() -> turnTracker.setStatesEnabled(player, sessionId, mapId, new StatesCommand(null, false)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        List<BoardEvent> shared = turnTracker.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(null, false));
        assertThat(shared.getFirst().map().stateTurnsGmOnly()).isFalse();
        assertThat(shared.getFirst().map().statesEnabled()).isTrue();
        // The tokens with turns left are sent again, so the players get them.
        assertThat(shared.subList(1, shared.size())).extracting(e -> e.token().id()).containsExactly(hero);
        assertThat(filter.forPlayers(shared.get(1)).token().states()).contains(new TokenStateDto(stunned.id(), 3));
        assertThat(playerSees(hero)).contains(new TokenStateDto(stunned.id(), 3));

        assertThat(turnTracker.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(null, false))).hasSize(1);
    }

    @Test
    void theGmEditsTheListAndRemovedStatesLeaveTheTokens() {
        enable();
        turnTracker.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
        set(gm, orc, stunned, true, 3);
        set(gm, hero, dead, true, null);

        List<CampaignStateDto> list = new ArrayList<>(snapshots.snapshot(gm, sessionId).states());
        list.removeLast(); // Dead
        list.set(0, new CampaignStateDto(stunned.id(), "Dazed", "stunned", false));
        list.add(new CampaignStateDto(null, "Burning", "burning", true));
        List<BoardEvent> events = campaignStates.update(gm, sessionId, new UpdateCampaignStatesRequest(list));

        assertThat(events.getFirst().type()).isEqualTo(EventType.STATES_CHANGED);
        assertThat(events.getFirst().states()).extracting(CampaignStateDto::name)
                .containsExactly("Dazed", "Prone", "Blind", "Paralyzed", "Disarmed", "Off balance", "Burning");
        assertThat(events.subList(1, events.size())).extracting(e -> e.token().id())
                .containsExactlyInAnyOrder(orc, hero);
        assertThat(statesOf(hero)).isEmpty();
        assertThat(statesOf(orc)).containsExactly(new TokenStateDto(stunned.id(), null)); // no longer timed
        assertThat(snapshots.snapshot(player, sessionId).states()).hasSize(7);
    }

    private boolean acted(UUID tokenId) {
        return snapshots.snapshot(gm, sessionId).maps().getFirst().tokens().stream()
                .filter(t -> t.id().equals(tokenId)).findFirst().map(TokenDto::acted).orElseThrow();
    }

    private CampaignStateDto state(String name) {
        return snapshots.snapshot(gm, sessionId).states().stream()
                .filter(s -> s.name().equals(name)).findFirst().orElseThrow();
    }

    @Test
    void aTokenInAStateThatKeepsItFromActingHasActedEveryTurn() {
        enable();
        turnTracker.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
        set(gm, orc, state("Prone"), true, null);
        assertThat(acted(orc)).isFalse();
        BoardEvent event = set(gm, orc, stunned, true, null);
        assertThat(event.token().acted()).isTrue();

        // The mark can still be taken off by hand, e.g. when it shakes the stun off.
        turnTracker.setActed(gm, sessionId, mapId, new SetActedCommand(orc, false));
        assertThat(acted(orc)).isFalse();
        List<BoardEvent> events = turnTracker.nextTurn(gm, sessionId, mapId);
        assertThat(events).filteredOn(e -> e.type() == EventType.TOKEN_UPDATED)
                .extracting(e -> e.token().id()).containsExactly(orc);
        assertThat(acted(orc)).isTrue();

        // Taken out of the state it keeps the mark until the next turn.
        set(gm, orc, stunned, false, null);
        assertThat(acted(orc)).isTrue();
        turnTracker.nextTurn(gm, sessionId, mapId);
        assertThat(acted(orc)).isFalse();
    }

    @Test
    void aStateThatRunsOutLetsTheTokenActInTheNextTurn() {
        enable();
        turnTracker.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
        set(gm, orc, stunned, true, 2);
        assertThat(acted(orc)).isTrue();
        turnTracker.nextTurn(gm, sessionId, mapId);
        assertThat(acted(orc)).isTrue();
        turnTracker.nextTurn(gm, sessionId, mapId);
        assertThat(statesOf(orc)).isEmpty();
        assertThat(acted(orc)).isFalse();
    }

    @Test
    void withoutTurnsOrStatesTheTokenIsNotMarked() {
        enable();
        set(gm, orc, stunned, true, null);
        assertThat(acted(orc)).isFalse();

        // Tracking turns from now on marks it.
        List<BoardEvent> events = turnTracker.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
        assertThat(events.subList(1, events.size())).extracting(e -> e.token().id()).containsExactly(orc);
        assertThat(acted(orc)).isTrue();

        // States switched off: the next turn lets it act; switched on again, it is marked again.
        turnTracker.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(false, null));
        turnTracker.nextTurn(gm, sessionId, mapId);
        assertThat(acted(orc)).isFalse();
        events = turnTracker.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(true, null));
        assertThat(events.subList(1, events.size())).extracting(e -> e.token().id()).containsExactly(orc);
        assertThat(acted(orc)).isTrue();
    }

    @Test
    void aStateEditedToKeepTokensFromActingMarksThoseInIt() {
        enable();
        turnTracker.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
        CampaignStateDto prone = state("Prone");
        set(gm, orc, prone, true, null);
        set(gm, hero, state("Blind"), true, null);

        List<CampaignStateDto> list = snapshots.snapshot(gm, sessionId).states().stream()
                .map(s -> s.id().equals(prone.id())
                        ? new CampaignStateDto(s.id(), s.name(), s.icon(), s.hasDuration(), false) : s)
                .toList();
        List<BoardEvent> events = campaignStates.update(gm, sessionId, new UpdateCampaignStatesRequest(list));

        assertThat(state("Prone").mayAct()).isFalse();
        assertThat(events.subList(1, events.size())).extracting(e -> e.token().id()).containsExactly(orc);
        assertThat(acted(orc)).isTrue();
        assertThat(acted(hero)).isFalse();
    }

    @Test
    void theListIsCheckedAndOnlyTheGmMayEditIt() {
        List<CampaignStateDto> list = snapshots.snapshot(gm, sessionId).states();
        assertThatThrownBy(() -> campaignStates.update(player, sessionId, new UpdateCampaignStatesRequest(list)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> campaignStates.update(gm, sessionId, new UpdateCampaignStatesRequest(
                List.of(new CampaignStateDto(null, "Odd", "no-such-icon", false)))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("icon");
        assertThatThrownBy(() -> campaignStates.update(gm, sessionId, new UpdateCampaignStatesRequest(
                List.of(new CampaignStateDto(null, "Hit", "dead", false),
                        new CampaignStateDto(null, " hit ", "dead", false)))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("two states");
        assertThatThrownBy(() -> campaignStates.update(gm, sessionId, new UpdateCampaignStatesRequest(
                List.of(new CampaignStateDto(null, " ", "dead", false)))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("name");

        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "Mallory"));
        UUID foreign = snapshots.snapshot(new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM),
                other.sessionId()).states().getFirst().id();
        assertThatThrownBy(() -> campaignStates.update(gm, sessionId, new UpdateCampaignStatesRequest(
                List.of(new CampaignStateDto(foreign, "Stolen", "dead", false)))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Unknown state");
        enable();
        assertThatThrownBy(() -> turnTracker.setTokenState(gm, sessionId, mapId,
                new SetTokenStateCommand(orc, foreign, true, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThat(snapshots.snapshot(gm, sessionId).states()).hasSize(7);
    }
}
