package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.GameTime;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.Rest;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand.NewEntry;
import se.eris.rrpg.remoterpg.dto.CopyTokensCommand;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.LightOutDto;
import se.eris.rrpg.remoterpg.dto.ResourcesRequest;
import se.eris.rrpg.remoterpg.dto.RestDto;
import se.eris.rrpg.remoterpg.dto.RestRequest;
import se.eris.rrpg.remoterpg.dto.RestUndoRequest;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetTokenLightCommand;
import se.eris.rrpg.remoterpg.dto.SettingsChange;
import se.eris.rrpg.remoterpg.dto.TimeMove;
import se.eris.rrpg.remoterpg.dto.TimeMovedDto;
import se.eris.rrpg.remoterpg.dto.TimeUndoRequest;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.TurnsCommand;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignInitiative;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignResources;
import se.eris.rrpg.remoterpg.service.CombatTracker;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TimeKeeper;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TurnTracker;
import se.eris.rrpg.remoterpg.web.ResourceController;
import se.eris.rrpg.remoterpg.web.TimeController;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.IntStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.entry;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * A campaign's in-game time: the GM keeps it, moves it and takes a move back; the rounds of fights, the turns outside
 * them and the rests move it on by themselves; the players see it unless the GM hides it; and the lights tokens carry
 * burn down with it, go out, and are lit again.
 */
@ApplicationTest
class GameTimeTests {

    private static final long HOUR = GameTime.HOUR;
    /** Day 1 at 08:00, where kept time starts unless the GM says otherwise. */
    private static final long EIGHT = 8 * HOUR;
    private static final Light TORCH = new Light(4, "#ffaa33", 1, true, true);

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TimeController controller;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    TurnTracker turns;
    @Autowired
    CombatTracker combats;
    @Autowired
    CampaignInitiative initiative;
    @Autowired
    CampaignResources resources;
    @Autowired
    ResourceController resourceController;
    @Autowired
    MapService maps;
    @Autowired
    DiceRolls dice;
    @Autowired
    PlayerFilter filter;
    @Autowired
    BrokerMessageRecorder broker;
    @Autowired
    ArchiveService archives;
    @Autowired
    TimeKeeper keeper;
    @Autowired
    BoardSettings boardSettings;
    @Autowired
    GameSessionRepository campaigns;

    UUID sessionId;
    UUID mapId;
    ParticipantPrincipal gm;
    ParticipantPrincipal alice;
    UUID vasana;
    String joinCode;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Time", "Alice");
        joinCode = campaign.joinCode();
        sessionId = campaign.sessionId();
        mapId = campaign.mapId();
        gm = campaign.gm();
        alice = campaign.player();
        vasana = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.PC, "Vasana", null, 35, 35,
                "#ff0000", alice.participantId(), null)).token().id();
    }

    private GameTime time(ParticipantPrincipal viewer) {
        return board(snapshots, viewer, sessionId).settings().time();
    }

    /** Keeps the time, from Day 1 at 08:00, with these lengths. */
    private GameTime keep(GameTime lengths) {
        return controller.update(sessionId, lengths.withKept(true), gm);
    }

    private GameTime keep() {
        return keep(GameTime.DEFAULT);
    }

    private TimeMovedDto move(long seconds) {
        return controller.move(sessionId, new TimeMove(seconds, null), gm);
    }

    private RollDto lastLine(ParticipantPrincipal viewer) {
        return dice.visibleTo(viewer, sessionId, false).getLast();
    }

    private TokenDto token(UUID map, UUID id) {
        return board(snapshots, gm, sessionId).maps().stream().filter(m -> m.id().equals(map)).findFirst()
                .orElseThrow().tokens().stream().filter(t -> t.id().equals(id)).findFirst().orElseThrow();
    }

    private Light light(UUID id) {
        return token(mapId, id).light();
    }

    private void setLight(ParticipantPrincipal actor, UUID id, Light light) {
        tokenCommands.setLight(actor, sessionId, mapId, new SetTokenLightCommand(id, light));
    }

    @Nested
    class Keeping {

        @Test
        void aCampaignDoesNotKeepTimeUntilTheGmDoes() {
            assertThat(time(gm)).extracting(GameTime::kept, GameTime::now).containsExactly(false, null);
            refused(() -> move(HOUR), HttpStatus.CONFLICT, "does not keep");
        }

        @Test
        void keepingItStartsItOnDay1At0800_orWhereTheGmSays() {
            assertThat(keep().now()).isEqualTo(EIGHT);

            TestCampaign other = TestCampaign.create(sessions, snapshots, "Late start");
            GameTime started = controller.update(other.sessionId(),
                    GameTime.DEFAULT.withKept(true).withNow(2 * GameTime.DAY + 22 * HOUR), other.gm());
            assertThat(GameTime.text(started.now())).isEqualTo("Day 3 · 22:00");
        }

        @Test
        void savingTheSettingsAgainLeavesTheTimeWhereItIs() {
            keep();
            move(3 * HOUR);

            GameTime saved = controller.update(sessionId,
                    GameTime.DEFAULT.withKept(true).withNow(0L).withRoundSeconds(6), gm);

            assertThat(saved.now()).isEqualTo(EIGHT + 3 * HOUR);
            assertThat(saved.roundSeconds()).isEqualTo(6);
        }

        @Test
        void notKeepingItHidesItButKeepsWhereItWas() {
            keep();
            move(HOUR);

            GameTime stopped = controller.update(sessionId, time(gm).withKept(false), gm);
            assertThat(stopped.running()).isFalse();
            refused(() -> move(HOUR), HttpStatus.CONFLICT, "does not keep");

            assertThat(keep().now()).isEqualTo(EIGHT + HOUR);
        }

        @Test
        void theLengthsAreChecked() {
            refused(() -> keep(GameTime.DEFAULT.withRoundSeconds(0)), HttpStatus.BAD_REQUEST, "round");
            refused(() -> keep(GameTime.DEFAULT.withTurnMinutes(24 * 60 + 1)), HttpStatus.BAD_REQUEST, "turn");
            refused(() -> keep(GameTime.DEFAULT.withRestMinutes(Map.of("Long rest", 0))), HttpStatus.BAD_REQUEST,
                    "rest");
            refused(() -> keep(GameTime.DEFAULT.withRestMinutes(Map.of(" ", 60))), HttpStatus.BAD_REQUEST, "name");
            refused(() -> keep(GameTime.DEFAULT.withRestMinutes(Map.of("x".repeat(31), 60))), HttpStatus.BAD_REQUEST,
                    "at most 30 characters");
            refused(() -> keep(GameTime.DEFAULT.withNow(-1L)), HttpStatus.BAD_REQUEST, "Day 1");
            Map<String, Integer> many = new HashMap<>();
            IntStream.rangeClosed(1, 21).forEach(i -> many.put("Rest " + i, 60));
            refused(() -> keep(GameTime.DEFAULT.withRestMinutes(many)), HttpStatus.BAD_REQUEST, "At most 20");
        }

        @Test
        void onlyTheGmKeepsAndMovesIt() {
            refused(() -> controller.update(sessionId, GameTime.DEFAULT.withKept(true), alice),
                    HttpStatus.FORBIDDEN, "game master");
            keep();
            refused(() -> controller.move(sessionId, new TimeMove(HOUR, null), alice), HttpStatus.FORBIDDEN,
                    "game master");
        }

        @Test
        void hiddenFromThePlayersTheyGetItWithoutWhatItIsNow() {
            keep(GameTime.DEFAULT.withPlayersSee(false));

            assertThat(time(alice).now()).isNull();
            assertThat(time(gm).now()).isEqualTo(EIGHT);
            assertThat(board(snapshots, gm, sessionId, true).settings().time().now()).isNull();
            BoardEvent moved = filter.forPlayers(BoardEvent.settingsChanged(
                    board(snapshots, gm, sessionId).settings()));
            assertThat(moved.settings().time().now()).isNull();
        }
    }

    @Nested
    class Moving {

        @BeforeEach
        void kept() {
            keep();
        }

        @Test
        void theGmMovesItOn_andTheDiceLogTellsFromWhenToWhen() {
            TimeMovedDto moved = move(HOUR + 20 * 60);

            assertThat(moved.from()).isEqualTo(EIGHT);
            assertThat(time(alice).now()).isEqualTo(EIGHT + HOUR + 20 * 60);
            RollDto line = lastLine(alice);
            assertThat(line.id()).isEqualTo(moved.undoId());
            assertThat(line.note()).isEqualTo("Time: Day 1 · 08:00 → Day 1 · 09:20");
        }

        @Test
        void orSetsItToADayAndTime() {
            controller.move(sessionId, new TimeMove(null, 3 * GameTime.DAY + 6 * HOUR), gm);

            assertThat(GameTime.text(time(gm).now())).isEqualTo("Day 4 · 06:00");
        }

        @Test
        void itStaysBetweenDay1AndDay100000() {
            refused(() -> move(-9 * HOUR), HttpStatus.BAD_REQUEST, "Day 1");
            refused(() -> controller.move(sessionId, new TimeMove(null, 100_000 * GameTime.DAY), gm),
                    HttpStatus.BAD_REQUEST, "Day 1");
            refused(() -> controller.move(sessionId, new TimeMove(HOUR, 0L), gm), HttpStatus.BAD_REQUEST,
                    "how much");
        }

        @Test
        void hiddenFromThePlayersItsLineIsTheGmsAlone() {
            controller.update(sessionId, time(gm).withPlayersSee(false), gm);

            move(HOUR);

            assertThat(lastLine(gm).hidden()).isTrue();
            assertThat(dice.visibleTo(alice, sessionId, false)).noneMatch(r -> r.note() != null
                    && r.note().startsWith("Time:"));
        }

        @Test
        void takingAMoveBackPutsTheTimeBackAndStrikesItsLine() {
            TimeMovedDto moved = move(8 * HOUR);
            move(HOUR);

            controller.undo(sessionId, new TimeUndoRequest(moved.undoId()), gm);

            assertThat(time(gm).now()).isEqualTo(EIGHT + HOUR);
            assertThat(dice.visibleTo(gm, sessionId, false)).filteredOn(r -> moved.undoId().equals(r.id()))
                    .extracting(RollDto::undone).containsExactly(true);
            refused(() -> controller.undo(sessionId, new TimeUndoRequest(moved.undoId()), gm),
                    HttpStatus.NOT_FOUND, "Too late");
        }

        @Test
        void onlyTheLast20MovesCanBeTakenBack() {
            TimeMovedDto first = move(60);
            TimeMovedDto second = move(60);
            for (int i = 0; i < 19; i++) {
                move(60);
            }

            refused(() -> controller.undo(sessionId, new TimeUndoRequest(first.undoId()), gm),
                    HttpStatus.NOT_FOUND, "Too late");
            controller.undo(sessionId, new TimeUndoRequest(second.undoId()), gm);
            assertThat(time(gm).now()).isEqualTo(EIGHT + 20 * 60);
            refused(() -> controller.undo(sessionId, new TimeUndoRequest(null), gm), HttpStatus.NOT_FOUND,
                    "Too late");
        }
    }

    @Nested
    class ByItself {

        @Test
        void aNewTurnMovesItOnByTheTurnLength_whenThereIsOne() {
            keep();
            turns.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
            turns.nextTurn(gm, sessionId, mapId);
            assertThat(time(gm).now()).isEqualTo(EIGHT);

            keep(time(gm).withTurnMinutes(10));
            List<BoardEvent> events = turns.nextTurn(gm, sessionId, mapId);

            assertThat(time(gm).now()).isEqualTo(EIGHT + 10 * 60);
            assertThat(events).extracting(BoardEvent::type).contains(EventType.SETTINGS_CHANGED);
        }

        @Test
        void eachRoundOfAFightMovesItOn_theFirstToo_andPreviousTakesARoundBack() {
            keep(GameTime.DEFAULT.withRoundSeconds(6));
            initiative.update(gm, sessionId, InitiativeRules.DEFAULT.withFormula("1").withWithoutSheet("1"));
            UUID orc = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.NPC, "Orc", null, 70,
                    35, "#00ff00", null, null)).token().id();
            combats.start(gm, sessionId, mapId, new CombatEntriesCommand(List.of(
                    new NewEntry(List.of(orc), null, null, null, null))));
            assertThat(time(gm).now()).isEqualTo(EIGHT + 6);

            combats.newRound(gm, sessionId, mapId);
            combats.newRound(gm, sessionId, mapId);
            assertThat(time(gm).now()).isEqualTo(EIGHT + 18);

            combats.previous(gm, sessionId, mapId);
            assertThat(time(gm).now()).isEqualTo(EIGHT + 12);
        }

        /** A fight of an orc on the map starts: its first round. */
        private void fight() {
            initiative.update(gm, sessionId, InitiativeRules.DEFAULT.withFormula("1").withWithoutSheet("1"));
            UUID orc = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.NPC, "Orc", null, 70,
                    35, "#00ff00", null, null)).token().id();
            combats.start(gm, sessionId, mapId, new CombatEntriesCommand(List.of(
                    new NewEntry(List.of(orc), null, null, null, null))));
        }

        private List<BoardEvent> show(boolean shown) {
            return maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(shown));
        }

        @Test
        void roundsAndTurnsOnAHiddenMapWait_andPassWhenItIsShown() {
            keep(GameTime.DEFAULT.withRoundSeconds(6).withTurnMinutes(10));
            show(false);
            turns.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
            assertThat(turns.nextTurn(gm, sessionId, mapId)).extracting(BoardEvent::type)
                    .doesNotContain(EventType.SETTINGS_CHANGED);
            fight();
            combats.newRound(gm, sessionId, mapId);
            CombatTracker.Change third = combats.newRound(gm, sessionId, mapId);
            combats.previous(gm, sessionId, mapId);
            combats.end(gm, sessionId, mapId);
            assertThat(third.events()).extracting(BoardEvent::type).doesNotContain(EventType.SETTINGS_CHANGED);
            assertThat(time(gm).now()).isEqualTo(EIGHT);
            move(HOUR);

            List<BoardEvent> shown = show(true);

            assertThat(shown).extracting(BoardEvent::type)
                    .containsExactly(EventType.MAP_UPDATED, EventType.SETTINGS_CHANGED);
            assertThat(time(alice).now()).isEqualTo(EIGHT + HOUR + 10 * 60 + 12);
            show(false);
            assertThat(show(true)).extracting(BoardEvent::type).containsExactly(EventType.MAP_UPDATED);
        }

        @Test
        void aRoundBegunWhileTheMapWasShownIsTakenBackWhenItIsShownAgain() {
            keep(GameTime.DEFAULT.withRoundSeconds(6));
            fight();
            combats.newRound(gm, sessionId, mapId);
            show(false);
            combats.previous(gm, sessionId, mapId);
            assertThat(time(gm).now()).isEqualTo(EIGHT + 12);

            show(true);

            assertThat(time(gm).now()).isEqualTo(EIGHT + 6);
        }

        @Test
        void aLightThatShouldHaveGoneOutMeanwhileGoesOutWhenTheMapIsShown() {
            keep(GameTime.DEFAULT.withRoundSeconds(600));
            setLight(gm, vasana, TORCH.withBurnsFor(600L));
            show(false);
            fight();
            assertThat(light(vasana).lit()).isTrue();

            List<BoardEvent> shown = show(true);

            assertThat(light(vasana).burntOut()).isTrue();
            assertThat(shown).extracting(BoardEvent::type).contains(EventType.TOKEN_UPDATED, EventType.LIGHTS_OUT);
        }

        @Test
        void savingTheSettingsKeepsWhatWaits_whichNobodyIsSent_norAnArchiveHas() throws IOException {
            keep(GameTime.DEFAULT.withRoundSeconds(6));
            show(false);
            fight();

            GameTime saved = controller.update(sessionId, time(gm).withRoundSeconds(10)
                    .withWaiting(Map.of(mapId, 5_000L)), gm);
            assertThat(saved.waiting()).isEmpty();
            assertThat(time(gm).waiting()).isEmpty();
            ByteArrayOutputStream file = new ByteArrayOutputStream();
            archives.export(sessionId, file);
            try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(file.toByteArray()))) {
                for (ZipEntry entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) {
                    assertThat(new String(zip.readAllBytes(), StandardCharsets.UTF_8)).doesNotContain("\"waiting\"");
                }
            }

            show(true);
            assertThat(time(gm).now()).isEqualTo(EIGHT + 6);
        }

        @Test
        void whatWaitsForAMapGoesWithIt_andWhenTheTimeIsNoLongerKept() {
            keep(GameTime.DEFAULT.withRoundSeconds(6));
            UUID cave = maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id();
            turns.setTurnsEnabled(gm, sessionId, cave, new TurnsCommand(true));
            keep(time(gm).withTurnMinutes(10));
            turns.nextTurn(gm, sessionId, cave);
            assertThat(waiting()).containsExactly(entry(cave, 600L));
            maps.removeMap(gm, sessionId, cave);
            assertThat(waiting()).isEmpty();

            show(false);
            fight();
            controller.update(sessionId, time(gm).withKept(false), gm);
            assertThat(show(true)).hasSize(1);
            assertThat(waiting()).isEmpty();
            assertThat(keep().now()).isEqualTo(EIGHT);
        }

        @Test
        void whatWaitsIsDroppedWhenTheTimeIsNoLongerKept_alsoWhenItIsKeptAgainBeforeTheMapIsShown() {
            keep(GameTime.DEFAULT.withRoundSeconds(6));
            show(false);
            fight();
            assertThat(waiting()).containsExactly(entry(mapId, 6L));

            controller.update(sessionId, time(gm).withKept(false), gm);
            assertThat(waiting()).isEmpty();
            keep();
            show(true);

            assertThat(time(gm).now()).isEqualTo(EIGHT);
        }

        /** What the campaign has waiting for its hidden maps. */
        private Map<UUID, Long> waiting() {
            return campaigns.require(sessionId).getTime().waiting();
        }

        @Test
        void aTimeOnlyTheGmSeesMovesOnAtOnce_andThePlayersHearNothing() {
            keep(GameTime.DEFAULT.withRoundSeconds(6).withPlayersSee(false));
            show(false);
            fight();
            CombatTracker.Change round = combats.newRound(gm, sessionId, mapId);

            assertThat(time(gm).now()).isEqualTo(EIGHT + 12);
            assertThat(round.events()).filteredOn(e -> e.type() == EventType.SETTINGS_CHANGED).singleElement()
                    .satisfies(e -> assertThat(filter.forPlayers(e)).isNull());
            TimeKeeper.Moved moved = keeper.move(gm, sessionId, new TimeMove(HOUR, null));
            assertThat(moved.events().getFirst()).satisfies(e -> assertThat(filter.forPlayers(e)).isNull());
            assertThat(keeper.undo(gm, sessionId, moved.id()).getFirst())
                    .satisfies(e -> assertThat(filter.forPlayers(e)).isNull());
            assertThat(filter.forPlayers(keeper.update(gm, sessionId, time(gm).withRoundSeconds(8))))
                    .satisfies(e -> assertThat(e.settings().time().roundSeconds()).isEqualTo(8));
        }

        @Test
        void aFightInACampaignThatKeepsNoTimeMovesNothing() {
            initiative.update(gm, sessionId, InitiativeRules.DEFAULT.withFormula("1").withWithoutSheet("1"));
            CombatTracker.Change started = combats.start(gm, sessionId, mapId, new CombatEntriesCommand(List.of(
                    new NewEntry(List.of(vasana), null, null, null, null))));

            assertThat(started.events()).extracting(BoardEvent::type).doesNotContain(EventType.SETTINGS_CHANGED);
            assertThat(time(gm).now()).isNull();
        }
    }

    @Nested
    class Resting {

        private static final List<Rest> RESTS = List.of(new Rest("Short rest", false), new Rest("Long rest", true));

        @BeforeEach
        void rests() {
            resources.update(gm, sessionId, new ResourcesRequest(List.of(), RESTS));
        }

        private RestDto rest(String name, UUID map) {
            return resourceController.rest(sessionId, new RestRequest(name, map, null), gm);
        }

        @Test
        void aRestWithALengthMovesTheTimeOn_andSaysSoInTheDiceLog() {
            keep(GameTime.DEFAULT.withRestMinutes(Map.of("Long rest", 8 * 60)));
            move(14 * HOUR); // Day 1 at 22:00

            RestDto rest = rest("long rest", mapId);

            assertThat(rest.from()).isEqualTo(22 * HOUR);
            assertThat(rest.to()).isEqualTo(GameTime.DAY + 6 * HOUR);
            List<RollDto> log = dice.visibleTo(alice, sessionId, false);
            assertThat(log.get(log.size() - 2).note()).isEqualTo("Long rest: Vasana");
            assertThat(log.getLast().note()).isEqualTo("Time: Day 1 · 22:00 → Day 2 · 06:00 (Long rest)");
        }

        @Test
        void aRestThatOnlyTakesTimeIsGiven_alsoWithNoPcsOnTheMap() {
            refused(() -> rest("Short rest", mapId), HttpStatus.BAD_REQUEST, "brings nothing back");
            keep(GameTime.DEFAULT.withRestMinutes(Map.of("Short rest", 60)));
            UUID cave = maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id();

            RestDto rest = rest("Short rest", cave);

            assertThat(rest.names()).isEmpty();
            assertThat(time(gm).now()).isEqualTo(EIGHT + HOUR);
            assertThat(dice.visibleTo(gm, sessionId, false)).extracting(RollDto::note).contains("Short rest");
        }

        @Test
        void aRestWithoutALengthMovesNothing() {
            keep();

            RestDto rest = rest("Long rest", mapId);

            assertThat(rest.from()).isNull();
            assertThat(time(gm).now()).isEqualTo(EIGHT);
        }

        @Test
        void takingTheRestBackTakesItsTimeBack() {
            keep(GameTime.DEFAULT.withRestMinutes(Map.of("Long rest", 8 * 60)));
            RestDto rest = rest("Long rest", mapId);

            resourceController.undoRest(sessionId, new RestUndoRequest(rest.undoId()), gm);

            assertThat(time(gm).now()).isEqualTo(EIGHT);
            assertThat(dice.visibleTo(gm, sessionId, false)).filteredOn(RollDto::undone).extracting(RollDto::note)
                    .containsExactly("Long rest: Vasana", "Time: Day 1 · 08:00 → Day 1 · 16:00 (Long rest)");
        }
    }

    @Nested
    class Lights {

        /** The light as the players get it: from an update, and with the board. */
        private List<Light> playersLights() {
            BoardEvent told = filter.forPlayers(BoardEvent.tokenUpdated(mapId, token(mapId, vasana)));
            return List.of(told.token().light(), board(snapshots, alice, sessionId).maps().getFirst().tokens()
                    .stream().filter(t -> t.id().equals(vasana)).findFirst().orElseThrow().light());
        }

        @Test
        void aLightTellsNothingOfATimeThePlayersDoNotSee() {
            keep(GameTime.DEFAULT.withPlayersSee(false));
            tokenCommands.relight(alice, sessionId, vasana);
            assertThat(light(vasana).outAt()).isEqualTo(EIGHT + HOUR);
            assertThat(playersLights()).allSatisfy(l -> {
                assertThat(l.lit()).isTrue();
                assertThat(l.burnsFor()).isEqualTo(HOUR);
                assertThat(l.outAt()).isNull();
            });

            move(HOUR / 2);
            setLight(alice, vasana, light(vasana).withLit(false));
            assertThat(light(vasana).left()).isEqualTo(HOUR / 2);
            assertThat(playersLights()).allSatisfy(l -> assertThat(l.left()).isNull());

            setLight(alice, vasana, light(vasana).withLit(true));
            move(HOUR);
            assertThat(playersLights()).allSatisfy(l -> assertThat(l.burntOut()).isTrue());
        }

        @Test
        void whenThePlayersMaySeeTheTimeTheyAreToldWhenTheLightsGoOut() {
            keep(GameTime.DEFAULT.withPlayersSee(false));
            try (BrokerMessageRecorder.Watch watch = broker.watch(BoardEventPublisher.playersTopic(sessionId))) {
                keep(GameTime.DEFAULT.withPlayersSee(false).withRoundSeconds(6));
                assertThat(watch.payloads()).noneMatch(p -> p.contains("TOKEN_UPDATED"));
                keep(GameTime.DEFAULT);
                assertThat(watch.payloads()).anyMatch(p -> p.contains("TOKEN_UPDATED")
                        && p.contains("\"outAt\":" + (EIGHT + HOUR)));
            }
            assertThat(playersLights()).allSatisfy(l -> assertThat(l.outAt()).isEqualTo(EIGHT + HOUR));
        }

        @BeforeEach
        void aTorch() {
            keep();
            setLight(gm, vasana, TORCH.withBurnsFor(HOUR));
        }

        @Test
        void aLitLightBurnsForItsTimeFromNow() {
            assertThat(light(vasana)).extracting(Light::lit, Light::burnsFor, Light::outAt)
                    .containsExactly(true, HOUR, EIGHT + HOUR);
        }

        @Test
        void whenItsTimeComesItGoesOut_keepingItsReachAndColor() {
            move(40 * 60);
            assertThat(light(vasana).lit()).isTrue();

            TimeMovedDto moved = move(20 * 60);

            Light out = light(vasana);
            assertThat(out).extracting(Light::lit, Light::left, Light::range, Light::color)
                    .containsExactly(false, 0L, 4.0, "#ffaa33");
            assertThat(out.burntOut()).isTrue();
            assertThat(moved.to()).isEqualTo(EIGHT + HOUR);
        }

        @Test
        void thePlayersHearOfTheirPcsLights_theGmOfAll() {
            maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(true));
            UUID orc = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.NPC, "Orc", null, 70,
                    35, "#00ff00", null, null)).token().id();
            setLight(gm, orc, TORCH.withBurnsFor(HOUR));

            BoardEvent out = keeper.move(gm, sessionId, new TimeMove(HOUR, null)).events().stream()
                    .filter(e -> e.type() == EventType.LIGHTS_OUT).findFirst().orElseThrow();

            assertThat(out.lightsOut()).extracting(LightOutDto::label).containsExactlyInAnyOrder("Vasana", "Orc");
            assertThat(filter.forPlayers(out).lightsOut())
                    .extracting(LightOutDto::label, LightOutDto::ownerParticipantId)
                    .containsExactly(tuple("Vasana", alice.participantId()));
        }

        @Test
        void takingTheMoveBackLightsItAgain() {
            TimeMovedDto moved = move(2 * HOUR);

            controller.undo(sessionId, new TimeUndoRequest(moved.undoId()), gm);

            assertThat(light(vasana)).extracting(Light::lit, Light::outAt).containsExactly(true, EIGHT + HOUR);
        }

        @Test
        void takingTheMoveBackLeavesALightLitAnewMeanwhile() {
            TimeMovedDto moved = move(2 * HOUR);
            controller.relight(sessionId, vasana, alice);

            controller.undo(sessionId, new TimeUndoRequest(moved.undoId()), gm);

            assertThat(time(gm).now()).isEqualTo(EIGHT);
            assertThat(light(vasana)).extracting(Light::lit, Light::outAt).containsExactly(true, EIGHT + 3 * HOUR);
        }

        @Test
        void putOutByHandItKeepsWhatItHasLeft_andBurnsOnWhenLitAgain() {
            move(15 * 60);
            setLight(alice, vasana, light(vasana).withLit(false));
            assertThat(light(vasana)).extracting(Light::lit, Light::left).containsExactly(false, 45 * 60L);

            move(HOUR);
            setLight(alice, vasana, light(vasana).withLit(true));

            assertThat(light(vasana).outAt()).isEqualTo(EIGHT + 75 * 60 + 45 * 60);
        }

        @Test
        void aPlayerCannotSayHowLongItBurns() {
            setLight(alice, vasana, light(vasana).withBurnsFor(null));

            assertThat(light(vasana).burnsFor()).isEqualTo(HOUR);
        }

        @Test
        void lightingANewOneStartsItOver_forTheGmAndThePlayersWhoMayMoveThePc() {
            move(HOUR);
            assertThat(light(vasana).burntOut()).isTrue();

            controller.relight(sessionId, vasana, alice);

            assertThat(light(vasana)).extracting(Light::lit, Light::outAt).containsExactly(true, EIGHT + 2 * HOUR);
            ParticipantPrincipal bob = new TestCampaign(sessionId, gm, alice, mapId, joinCode).join(members, "Bob");
            controller.relight(sessionId, vasana, bob); // players move any PC, by default
            boardSettings.updateSettings(gm, sessionId, new SettingsChange(false, null, null, null, null, null));
            refused(() -> controller.relight(sessionId, vasana, bob), HttpStatus.FORBIDDEN, "may not");
        }

        @Test
        void aBurningLightFollowsTheCharacterToItsOtherMaps() {
            UUID cave = maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id();
            UUID copy = tokenCommands.copyTokens(gm, sessionId, cave, new CopyTokensCommand(List.of(vasana), 35, 35,
                    null)).getFirst().token().id();

            setLight(alice, vasana, light(vasana).withLit(false));
            assertThat(token(cave, copy).light().lit()).isFalse();
            move(HOUR);
            controller.relight(sessionId, vasana, gm);

            assertThat(token(cave, copy).light()).extracting(Light::lit, Light::outAt)
                    .containsExactly(true, EIGHT + 2 * HOUR);
        }

    }

    @Test
    void theCampaignFileKeepsItsTime() throws IOException {
        keep(GameTime.DEFAULT.withRoundSeconds(6).withRestMinutes(Map.of("Long rest", 480)));
        move(30 * HOUR);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        archives.export(sessionId, out);

        SessionInfo imported = archives.importArchive(new ByteArrayInputStream(out.toByteArray()), "Morgan", null);

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM);
        GameTime copied = board(snapshots, newGm, imported.sessionId()).settings().time();
        assertThat(copied).extracting(GameTime::kept, GameTime::now, GameTime::roundSeconds)
                .containsExactly(true, EIGHT + 30 * HOUR, 6);
        assertThat(copied.restSeconds("long REST")).isEqualTo(8 * HOUR);
    }
}
