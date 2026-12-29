package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.Resource;
import se.eris.rrpg.remoterpg.domain.Rest;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand.NewEntry;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.ResourceChangedDto;
import se.eris.rrpg.remoterpg.dto.ResourceDto;
import se.eris.rrpg.remoterpg.dto.ResourcesRequest;
import se.eris.rrpg.remoterpg.dto.RestDto;
import se.eris.rrpg.remoterpg.dto.RestRequest;
import se.eris.rrpg.remoterpg.dto.RestUndoRequest;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetCurrentHpRequest;
import se.eris.rrpg.remoterpg.dto.SetResourceRequest;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignInitiative;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignResources;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.CombatTracker;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.HitLocations;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.RulesUpdate;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.web.ResourceController;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** The campaign's resources: the GM's list, spending and getting them, the Dice log's lines, rests and files. */
@ApplicationTest
class ResourceTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    CampaignResources campaignResources;
    @Autowired
    CharacterSheets sheets;
    @Autowired
    ResourceController controller;
    @Autowired
    DiceRolls dice;
    @Autowired
    HitLocations hitLocations;
    @Autowired
    CharacterSheetRepository sheetRows;
    @Autowired
    MapService maps;
    @Autowired
    CampaignInitiative initiative;
    @Autowired
    CombatTracker combats;
    @Autowired
    ArchiveService archives;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    ParticipantPrincipal otherPlayer;
    UUID sessionId;
    UUID mapId;
    UUID hero;
    UUID pip;
    UUID orc;

    private static final List<Rest> RESTS = List.of(new Rest("Short rest", false), new Rest("Long rest", true));

    @BeforeEach
    void setUp() {
        TestCampaign made = TestCampaign.create(sessions, members, snapshots, "Resources", "Alice");
        sessionId = made.sessionId();
        gm = made.gm();
        mapId = made.mapId();
        player = made.player();
        otherPlayer = made.join(members, "Bob");
        hero = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.PC, "Hero", null, 35, 35,
                "#ff0000", player.participantId(), null, Dtos.sheetInput(Map.of("POW", 12), null, null), null))
                .token().id();
        pip = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.PC, "Pip", null, 70, 35,
                "#ff0000", otherPlayer.participantId(), null)).token().id();
        orc = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Orc", null, 105, 35,
                "#00ff00", null, null, Dtos.sheetInput(Map.of("POW", 8), null, null), null)).token().id();
    }

    private static Resource resource(String name, Integer max, String formula, boolean own, String rest) {
        return new Resource(null, name, max, formula, own, false, rest, false, false);
    }

    private static Resource shared(String name, int max) {
        return new Resource(null, name, max, null, false, true, null, false, true);
    }

    /** Saves the resources (with the two rests) and gives them as stored, by name. */
    private Map<String, Resource> save(Resource... resources) {
        RulesUpdate update = campaignResources.update(gm, sessionId, new ResourcesRequest(List.of(resources), RESTS));
        Map<String, Resource> byName = new HashMap<>();
        update.event().resources().forEach(r -> byName.put(r.name(), r));
        return byName;
    }

    private Map<String, Resource> magic() {
        return save(resource("Magic points", null, "$POW", false, "Short rest"),
                resource("Spell slots", null, null, true, "Long rest"),
                new Resource(null, "Death saves failed", 3, null, false, true, "Long rest", true, false),
                shared("Bennies", 3));
    }

    private CharacterSheetDto sheetOf(ParticipantPrincipal actor, UUID token) {
        return sheets.get(actor, sessionId, token);
    }

    private static ResourceDto named(CharacterSheetDto sheet, String name) {
        return sheet.resources().stream().filter(r -> r.name().equals(name)).findFirst().orElse(null);
    }

    private ResourceChangedDto add(ParticipantPrincipal actor, UUID token, Resource resource, int add) {
        return controller.setResource(sessionId, token, new SetResourceRequest(resource.id(), null, add, null), actor);
    }

    private ResourceChangedDto set(ParticipantPrincipal actor, UUID token, Resource resource, int value) {
        return controller.setResource(sessionId, token, new SetResourceRequest(resource.id(), value, null, null),
                actor);
    }

    private TokenDto tokenAs(ParticipantPrincipal viewer, UUID token) {
        return board(snapshots, viewer, sessionId).maps().getFirst().tokens().stream()
                .filter(t -> t.id().equals(token)).findFirst().orElseThrow();
    }

    private RollDto lastLine(ParticipantPrincipal viewer) {
        return dice.visibleTo(viewer, sessionId, false).getLast();
    }

    @Nested
    class Saving {

        @Test
        void everybodyGetsThemAsStored() {
            RulesUpdate update = campaignResources.update(gm, sessionId, new ResourcesRequest(
                    List.of(resource(" Magic points ", null, "$POW", false, "short REST")), RESTS));

            assertThat(update.event().type()).isEqualTo(EventType.RESOURCES_CHANGED);
            Resource stored = update.event().resources().getFirst();
            assertThat(stored.id()).isNotNull();
            assertThat(stored.name()).isEqualTo("Magic points");
            assertThat(stored.rest()).isEqualTo("Short rest");
            assertThat(board(snapshots, player, sessionId).resources()).containsExactly(stored);
            assertThat(board(snapshots, player, sessionId).rests()).isEqualTo(RESTS);
        }

        @Test
        void aCampaignStartsWithNoneAndTheOneRest() {
            assertThat(board(snapshots, gm, sessionId).resources()).isEmpty();
            assertThat(board(snapshots, gm, sessionId).rests()).containsExactly(new Rest("Rest", false));
        }

        @Test
        void onlyTheGmSavesThem() {
            refused(() -> campaignResources.update(player, sessionId, new ResourcesRequest(List.of(), null)),
                    HttpStatus.FORBIDDEN, "game master");
        }

        @Test
        void aMaximumReadingAStatTheCampaignHasNotIsRefused() {
            refused(() -> save(resource("Luck", null, "$LUCK", false, null)), HttpStatus.BAD_REQUEST,
                    "there is no stat LUCK");
        }

        @Test
        void theSheetsAreSentAgainWithTheirResources() {
            RulesUpdate update = campaignResources.update(gm, sessionId, new ResourcesRequest(
                    List.of(resource("Magic points", null, "$POW", false, null)), null));

            CharacterSheetDto heroSheet = update.sheets().stream().map(c -> c.sheet().sheet())
                    .filter(s -> s.tokenIds().contains(hero)).findFirst().orElseThrow();
            assertThat(named(heroSheet, "Magic points")).extracting(ResourceDto::current, ResourceDto::max)
                    .containsExactly(12, 12);
        }

        @Test
        void renamingKeepsTheValues() {
            Resource mp = magic().get("Magic points");
            add(gm, hero, mp, -5);

            campaignResources.update(gm, sessionId, new ResourcesRequest(List.of(new Resource(mp.id(), "Mana", null,
                    "$POW", false, false, null, false, false)), null));

            assertThat(named(sheetOf(gm, hero), "Mana").current()).isEqualTo(7);
        }

        @Test
        void savingAgainKeepsWhatTheSheetsHave() {
            Map<String, Resource> resources = magic();
            add(gm, hero, resources.get("Magic points"), -5);

            campaignResources.update(gm, sessionId, new ResourcesRequest(List.copyOf(resources.values()), RESTS));

            assertThat(named(sheetOf(gm, hero), "Magic points").current()).isEqualTo(7);
        }
    }

    @Nested
    class EverybodySees {

        @Test
        void theResourcesEverybodySeesAreOnEveryPcTokenForEverybody() {
            Resource bennies = save(shared("Bennies", 3), resource("Magic points", null, "$POW", false, null))
                    .get("Bennies");

            assertThat(tokenAs(otherPlayer, hero).resources())
                    .containsExactly(new ResourceDto(bennies.id(), "Bennies", 3, 3, null));
            assertThat(tokenAs(player, pip).resources()).extracting(ResourceDto::current).containsExactly(3);
            assertThat(tokenAs(gm, orc).resources()).isEmpty();
        }

        @Test
        void savingSendsThePcsWithoutASheetToo() {
            RulesUpdate update = campaignResources.update(gm, sessionId,
                    new ResourcesRequest(List.of(shared("Bennies", 3)), null));

            assertThat(update.wounds()).extracting(BoardEvent::token).extracting(TokenDto::id).containsExactly(pip);
            assertThat(update.sheets()).flatExtracting(CharacterSheets.Change::tokens)
                    .extracting(e -> e.token().id()).contains(hero);
        }

        @Test
        void aChangeSendsTheTokenAgain() {
            Resource bennies = save(shared("Bennies", 3)).get("Bennies");

            CharacterSheets.ResourceSet set = sheets.setResource(gm, sessionId, hero,
                    new SetResourceRequest(bennies.id(), null, 1, null));

            assertThat(set.change().tokens()).extracting(e -> e.token().resources().getFirst().current())
                    .containsExactly(4);
            assertThat(tokenAs(otherPlayer, hero).resources().getFirst().current()).isEqualTo(4);
        }

        @Test
        void aChangeOfAnotherResourceLeavesTheTokenAlone() {
            Resource mp = save(shared("Bennies", 3), resource("Magic points", null, "$POW", false, null))
                    .get("Magic points");

            CharacterSheets.ResourceSet set = sheets.setResource(gm, sessionId, hero,
                    new SetResourceRequest(mp.id(), null, -1, null));

            assertThat(set.change().tokens()).isEmpty();
        }
    }

    @Nested
    class Spending {

        @Test
        void aPlayerSpendsFromTheirOwnPc() {
            Resource mp = magic().get("Magic points");

            ResourceChangedDto changed = add(player, hero, mp, -3);

            assertThat(named(changed.sheet(), "Magic points").current()).isEqualTo(9);
            assertThat(changed.line()).isNull();
        }

        @Test
        void aPlayersChangeStopsAtTheMaximum() {
            Resource mp = magic().get("Magic points");

            assertThat(named(add(player, hero, mp, 5).sheet(), "Magic points").current()).isEqualTo(12);
            assertThat(named(set(player, hero, mp, 40).sheet(), "Magic points").current()).isEqualTo(12);
        }

        @Test
        void theGmGivesBeyondItAndThePlayerKeepsIt() {
            Resource mp = magic().get("Magic points");

            assertThat(named(add(gm, hero, mp, 2).sheet(), "Magic points").current()).isEqualTo(14);
            assertThat(named(add(player, hero, mp, 1).sheet(), "Magic points").current()).isEqualTo(14);
            assertThat(named(add(player, hero, mp, -1).sheet(), "Magic points").current()).isEqualTo(13);
        }

        @Test
        void nothingGoesBelow0OrAbove999() {
            Resource mp = magic().get("Magic points");

            assertThat(named(add(gm, hero, mp, -50).sheet(), "Magic points").current()).isZero();
            assertThat(named(set(gm, hero, mp, 5000).sheet(), "Magic points").current()).isEqualTo(Resource.MOST);
        }

        @Test
        void aPlayerChangesOnlyTheirOwnPcs() {
            Resource mp = magic().get("Magic points");

            refused(() -> add(otherPlayer, hero, mp, -1), HttpStatus.FORBIDDEN, "PCs you control");
        }

        @Test
        void aPcWithoutASheetGetsOne() {
            Resource bennies = magic().get("Bennies");
            assertThat(sheetRows.findIn(sessionId, tokenAs(gm, pip).characterId())).isEmpty();

            assertThat(named(add(gm, pip, bennies, 1).sheet(), "Bennies").current()).isEqualTo(4);
            assertThat(sheetRows.findIn(sessionId, tokenAs(gm, pip).characterId())).isPresent();
        }

        @Test
        void npcsHaveNoneOfThePcsOnlyResources() {
            Resource bennies = magic().get("Bennies");

            refused(() -> add(gm, orc, bennies, 1), HttpStatus.BAD_REQUEST, "Orc has no Bennies");
        }

        @Test
        void aResourceOfTheCharactersOwnMaximumNeedsOne() {
            Resource slots = magic().get("Spell slots");

            refused(() -> add(gm, hero, slots, 1), HttpStatus.BAD_REQUEST, "Hero has no Spell slots");
        }

        @Test
        void theRequestIsChecked() {
            Resource mp = magic().get("Magic points");

            refused(() -> controller.setResource(sessionId, hero, new SetResourceRequest(null, 1, null, null), gm),
                    HttpStatus.BAD_REQUEST, "The resource is required");
            refused(() -> controller.setResource(sessionId, hero, new SetResourceRequest(mp.id(), 1, 1, null), gm),
                    HttpStatus.BAD_REQUEST, "either");
            refused(() -> controller.setResource(sessionId, hero, new SetResourceRequest(UUID.randomUUID(), 1, null,
                    null), gm), HttpStatus.BAD_REQUEST, "no such resource");
        }
    }

    @Nested
    class DiceLog {

        @Test
        void aChangeEverybodySeesGoesInTheLog() {
            Resource bennies = magic().get("Bennies");

            ResourceChangedDto changed = add(player, hero, bennies, -1);

            RollDto line = lastLine(otherPlayer);
            assertThat(line.id()).isEqualTo(changed.line());
            assertThat(line.note()).isEqualTo("Hero · Bennies 3 → 2");
            assertThat(line.participantId()).isEqualTo(player.participantId());
            assertThat(line.name()).isEqualTo("Alice");
            assertThat(line.tokenId()).isEqualTo(hero);
            assertThat(line.hidden()).isFalse();
            assertThat(changed.from()).isEqualTo(3);
        }

        @Test
        void quickChangesGoOnOneLine() {
            Resource bennies = magic().get("Bennies");

            UUID first = add(gm, hero, bennies, 1).line();
            ResourceChangedDto second = add(gm, hero, bennies, 1);

            assertThat(second.line()).isEqualTo(first);
            assertThat(second.from()).isEqualTo(3);
            assertThat(lastLine(player).note()).isEqualTo("Hero · Bennies 3 → 5");
            assertThat(dice.visibleTo(player, sessionId, false)).filteredOn(r -> first.equals(r.id())).hasSize(1);
        }

        @Test
        void anotherOnesChangeGetsALineOfItsOwn() {
            Resource bennies = magic().get("Bennies");

            UUID first = add(gm, hero, bennies, 1).line();

            assertThat(add(player, hero, bennies, -1).line()).isNotEqualTo(first);
        }

        @Test
        void takingAChangeBackStrikesItsLineThrough() {
            Resource bennies = magic().get("Bennies");
            ResourceChangedDto spent = add(player, hero, bennies, -1);

            ResourceChangedDto back = controller.setResource(sessionId, hero,
                    new SetResourceRequest(bennies.id(), spent.from(), null, spent.line()), player);

            assertThat(back.line()).isNull();
            assertThat(named(back.sheet(), "Bennies").current()).isEqualTo(3);
            RollDto line = lastLine(gm);
            assertThat(line.id()).isEqualTo(spent.line());
            assertThat(line.undone()).isTrue();
            assertThat(add(player, hero, bennies, -1).line()).isNotEqualTo(spent.line());
        }

        @Test
        void onlyTheOneWhoMadeTheChangeStrikesItThrough() {
            Resource bennies = magic().get("Bennies");
            UUID line = add(player, hero, bennies, -1).line();

            controller.setResource(sessionId, hero, new SetResourceRequest(bennies.id(), 3, null, line), gm);

            assertThat(dice.visibleTo(gm, sessionId, false)).filteredOn(r -> line.equals(r.id()))
                    .extracting(RollDto::undone).containsExactly(false);
        }

        @Test
        void otherResourcesStayOutOfTheLog() {
            Resource mp = magic().get("Magic points");
            int lines = dice.visibleTo(gm, sessionId, false).size();

            add(gm, hero, mp, -1);

            assertThat(dice.visibleTo(gm, sessionId, false)).hasSize(lines);
        }

        @Test
        void anNpcsChangeIsTheGmsOnly() {
            Resource luck = save(new Resource(null, "Luck", 3, null, false, false, null, false, true)).get("Luck");

            add(gm, orc, luck, -1);

            assertThat(lastLine(gm).hidden()).isTrue();
            assertThat(dice.visibleTo(player, sessionId, false)).noneMatch(r -> "Orc · Luck 3 → 2".equals(r.note()));
        }
    }

    @Nested
    class Rests {

        private Map<String, Resource> resources;
        private UUID heroCharacter;

        @BeforeEach
        void spend() {
            resources = magic();
            heroCharacter = tokenAs(gm, hero).characterId();
            hitLocations.update(gm, sessionId, Dtos.hitPoints(true, true, false, 20,
                    Dtos.defaultTable(board(snapshots, gm, sessionId).hitPoints()).locations()));
            sheets.replace(gm, sessionId, hero, new SheetInput(Map.of("POW", 12), null, new SheetInput.Hp(10, null),
                    null, null, null, null, null, null, null, Map.of("Spell slots", 4)));
            sheets.setCurrentHp(gm, sessionId, hero, new SetCurrentHpRequest(null, 4));
            add(gm, hero, resources.get("Magic points"), -10);
            add(gm, hero, resources.get("Spell slots"), -3);
            add(gm, hero, resources.get("Death saves failed"), 2);
        }

        private RestDto rest(String name) {
            return controller.rest(sessionId, new RestRequest(name, mapId, null), gm);
        }

        private int current(String name) {
            return named(sheetOf(gm, hero), name).current();
        }

        @Test
        void aShortRestBringsBackWhatComesBackWithIt() {
            RestDto rest = rest("short rest");

            assertThat(rest.rest()).isEqualTo("Short rest");
            assertThat(rest.names()).containsExactly("Hero", "Pip");
            assertThat(current("Magic points")).isEqualTo(12);
            assertThat(current("Spell slots")).isEqualTo(1);
            assertThat(current("Death saves failed")).isEqualTo(2);
            assertThat(sheetOf(gm, hero).total().current()).isEqualTo(4);
        }

        @Test
        void aLongRestAlsoDoesWhatTheShortOneDoesEmptiesWhatCountsUpAndHeals() {
            rest("Long rest");

            assertThat(current("Magic points")).isEqualTo(12);
            assertThat(current("Spell slots")).isEqualTo(4);
            assertThat(current("Death saves failed")).isZero();
            assertThat(sheetOf(gm, hero).total().current()).isEqualTo(10);
        }

        @Test
        void itGoesInTheLogNamingThePcs() {
            RestDto rest = rest("Long rest");

            RollDto line = lastLine(player);
            assertThat(line.id()).isEqualTo(rest.undoId());
            assertThat(line.note()).isEqualTo("Long rest: Hero, Pip");
            assertThat(line.pcs()).extracting(RollDto.PcRoll::tokenId).containsExactly(hero, pip);
        }

        @Test
        void takingItBackPutsBackWhatIsStillAsItLeftIt() {
            RestDto rest = rest("Long rest");
            add(gm, hero, resources.get("Magic points"), -1);

            int changed = controller.undoRest(sessionId, new RestUndoRequest(rest.undoId()), gm);

            assertThat(changed).isEqualTo(1);
            assertThat(current("Magic points")).isEqualTo(11);
            assertThat(current("Spell slots")).isEqualTo(1);
            assertThat(current("Death saves failed")).isEqualTo(2);
            assertThat(sheetOf(gm, hero).total().current()).isEqualTo(4);
            assertThat(dice.visibleTo(gm, sessionId, false)).filteredOn(r -> rest.undoId().equals(r.id()))
                    .extracting(RollDto::undone).containsExactly(true);
        }

        @Test
        void aRestIsTakenBackOnce() {
            RestDto rest = rest("Short rest");
            controller.undoRest(sessionId, new RestUndoRequest(rest.undoId()), gm);

            refused(() -> controller.undoRest(sessionId, new RestUndoRequest(rest.undoId()), gm),
                    HttpStatus.NOT_FOUND, "Too late");
        }

        @Test
        void onlyTheGmGivesOrTakesBackARest() {
            refused(() -> controller.rest(sessionId, new RestRequest("Short rest", mapId, null), player),
                    HttpStatus.FORBIDDEN, "game master");
            RestDto rest = rest("Short rest");
            refused(() -> controller.undoRest(sessionId, new RestUndoRequest(rest.undoId()), player),
                    HttpStatus.FORBIDDEN, "game master");
        }

        @Test
        void theRestAndTheMapMustBeTheCampaigns() {
            refused(() -> rest("Nap"), HttpStatus.BAD_REQUEST, "no rest called Nap");
            refused(() -> controller.rest(sessionId, new RestRequest("Short rest", UUID.randomUUID(), null), gm),
                    HttpStatus.NOT_FOUND, "Map not found");
            refused(() -> controller.rest(sessionId, new RestRequest(null, mapId, null), gm), HttpStatus.BAD_REQUEST,
                    "Choose a rest");
        }

        @Test
        void aMapWithoutPcsHasNobodyToRest() {
            UUID cave = maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id();

            refused(() -> controller.rest(sessionId, new RestRequest("Short rest", cave, null), gm),
                    HttpStatus.BAD_REQUEST, "no PCs");
        }

        @Test
        void aRestThatBringsNothingBackIsRefused() {
            campaignResources.update(gm, sessionId, new ResourcesRequest(List.of(), RESTS));

            refused(() -> rest("Short rest"), HttpStatus.BAD_REQUEST, "brings nothing back");
            assertThat(rest("Long rest").names()).containsExactly("Hero", "Pip");
        }

        @Test
        void notDuringAFight() {
            initiative.update(gm, sessionId, InitiativeRules.DEFAULT.withFormula("1").withWithoutSheet(""));
            combats.start(gm, sessionId, mapId, new CombatEntriesCommand(List.of(
                    new NewEntry(List.of(hero), null, null, null, null))));

            refused(() -> rest("Short rest"), HttpStatus.CONFLICT, "fight");
            assertThat(heroCharacter).isNotNull();
        }
    }

    @Nested
    class Files {

        @Test
        void aSheetFileSetsHowMuchAndTheCharactersOwnMaximum() {
            magic();

            CharacterSheetDto sheet = sheets.replace(gm, sessionId, hero, new SheetInput(Map.of("POW", 12), null,
                    null, null, null, null, null, null, null, Map.of("magic POINTS", 5, "Nothing", 3),
                    Map.of("Spell slots", 2, "Magic points", 40))).sheetFor(gm);

            assertThat(named(sheet, "Magic points")).extracting(ResourceDto::current, ResourceDto::max)
                    .containsExactly(5, 12);
            assertThat(named(sheet, "Spell slots")).extracting(ResourceDto::current, ResourceDto::max)
                    .containsExactly(2, 2);
        }

        @Test
        void noMaximumOfItsOwnTakesTheResourceAway() {
            magic();
            sheets.replace(gm, sessionId, hero, new SheetInput(null, null, null, null, null, null, null, null, null,
                    null, Map.of("Spell slots", 2)));
            Map<String, Integer> none = new HashMap<>();
            none.put("Spell slots", null);

            CharacterSheetDto sheet = sheets.replace(gm, sessionId, hero, new SheetInput(null, null, null, null, null,
                    null, null, null, null, null, none)).sheetFor(gm);

            assertThat(named(sheet, "Spell slots")).isNull();
        }

        @Test
        void aFileWithoutResourcesKeepsThoseTheSheetHas() {
            Resource mp = magic().get("Magic points");
            add(gm, hero, mp, -4);

            sheets.replace(gm, sessionId, hero, Dtos.sheetInput(Map.of("POW", 12), null, null));

            assertThat(named(sheetOf(gm, hero), "Magic points").current()).isEqualTo(8);
        }

        @Test
        void theCampaignFileKeepsThemAndWhatEachSheetHas() throws IOException {
            Map<String, Resource> resources = magic();
            add(gm, hero, resources.get("Magic points"), -4);
            sheets.replace(gm, sessionId, hero, new SheetInput(null, null, null, null, null, null, null, null, null,
                    null, Map.of("Spell slots", 3)));
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            archives.export(sessionId, out);

            SessionInfo imported = archives.importArchive(new ByteArrayInputStream(out.toByteArray()), "Morgan",
                    null);

            ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(),
                    Role.GM);
            assertThat(board(snapshots, newGm, imported.sessionId()).resources()).extracting(Resource::name)
                    .containsExactly("Magic points", "Spell slots", "Death saves failed", "Bennies");
            assertThat(board(snapshots, newGm, imported.sessionId()).rests()).isEqualTo(RESTS);
            CharacterSheetDto copy = sheets.visible(newGm, imported.sessionId()).stream()
                    .filter(s -> s.resources().stream().anyMatch(r -> r.name().equals("Spell slots")))
                    .findFirst().orElseThrow();
            assertThat(named(copy, "Magic points").current()).isEqualTo(8);
            assertThat(named(copy, "Spell slots").max()).isEqualTo(3);
        }
    }
}
