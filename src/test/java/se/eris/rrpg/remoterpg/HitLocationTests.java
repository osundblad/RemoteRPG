package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.HitRoll;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.RollRange;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.HitLocationDto;
import se.eris.rrpg.remoterpg.dto.HitLocationTableDto;
import se.eris.rrpg.remoterpg.dto.HitPointsDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.HitLocations;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.StoreProbe;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * The campaign's hit point settings: Total HP and the hit location tables, their locations and the rolls that hit them.
 */
@ApplicationTest
class HitLocationTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    HitLocations hitLocations;
    @Autowired
    PlayerFilter filter;
    @Autowired
    PlayState state;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;

    @BeforeEach
    void setUp() {
        TestCampaign made = TestCampaign.create(sessions, members, snapshots, "Hit points", "Alice");
        sessionId = made.sessionId();
        gm = made.gm();
        player = made.player();
    }

    private HitPointsDto current() {
        return board(snapshots, gm, sessionId).hitPoints();
    }

    private BoardEvent save(boolean enabled, int die, HitLocationDto... locations) {
        return hitLocations.update(gm, sessionId, Dtos.hitPoints(enabled, true, true, die, List.of(locations)));
    }

    @Test
    void aNewCampaignHasTotalHpAndAHumanoidOnD20WithoutTrackingHitPoints() {
        HitPointsDto hitPoints = board(snapshots, player, sessionId).hitPoints();
        assertThat(hitPoints.enabled()).isFalse();
        assertThat(hitPoints.totalHpUsed()).isTrue();
        assertThat(Dtos.die(Dtos.defaultTable(hitPoints))).isEqualTo(20);
        assertThat(Dtos.defaultTable(hitPoints).locations())
                .extracting(l -> l.name() + " " + Dtos.range(l))
                .containsExactly("Right leg 1-3", "Left leg 4-6", "Abdomen 7-9", "Chest 10-12", "Right arm 13-15",
                        "Left arm 16-18", "Head 19-20");
    }

    @Test
    void theDefaultLocationsFormAFigureAndTheGmMovesTheBoxesWithinTheGrid() {
        assertThat(Dtos.defaultTable(current()).locations()).allSatisfy(l -> assertThat(l.box()).isNotNull());
        assertThat(Dtos.defaultTable(current()).locations().getLast().box())
                .isEqualTo(new HitLocationDto.Box(3, 0, 2, 2));

        List<HitLocationDto> list = new ArrayList<>(Dtos.defaultTable(current()).locations());
        HitLocationDto head = list.removeLast();
        list.add(new HitLocationDto(head.id(), head.name(), head.rolls(), new HitLocationDto.Box(6, 8, 2, 2)));
        list.set(0, new HitLocationDto(list.getFirst().id(), "Right leg", RollRange.only(1, 3), null));
        hitLocations.update(gm, sessionId, Dtos.hitPoints(true, true, true, 20, list));
        assertThat(Dtos.defaultTable(current()).locations().getLast().box())
                .isEqualTo(new HitLocationDto.Box(6, 8, 2, 2));
        assertThat(Dtos.defaultTable(current()).locations().getFirst().box()).isNull();

        list.set(0, new HitLocationDto(list.getFirst().id(), "Right leg", RollRange.only(1, 3),
                new HitLocationDto.Box(13, 9, 2, 1)));
        refused(() -> hitLocations.update(gm, sessionId, Dtos.hitPoints(true, true, true, 20, list)),
                HttpStatus.BAD_REQUEST, "inside the 14 by 10 grid");
        list.set(0, new HitLocationDto(list.getFirst().id(), "Right leg", RollRange.only(1, 3),
                new HitLocationDto.Box(6, 9, 2, 1)));
        refused(() -> hitLocations.update(gm, sessionId, Dtos.hitPoints(true, true, true, 20, list)),
                HttpStatus.BAD_REQUEST, "Right leg and Head overlap");
    }

    @Test
    void boxesSnapToHalfCellsAndTotalHpHasABoxOfItsOwn() {
        assertThat(Dtos.defaultTable(current()).totalBox()).isEqualTo(new HitLocationDto.Box(0, 0, 2, 2));

        List<HitLocationDto> list = new ArrayList<>(Dtos.defaultTable(current()).locations());
        HitLocationDto head = list.removeLast();
        list.add(new HitLocationDto(head.id(), head.name(), head.rolls(),
                new HitLocationDto.Box(3.5, 0, 1.5, 2)));
        HitLocationDto.Box total = new HitLocationDto.Box(6, 7.5, 2, 2.5);
        hitLocations.update(gm, sessionId, Dtos.hitPoints(true, true, true, 20, list, false, total));
        assertThat(Dtos.defaultTable(current()).locations().getLast().box())
                .isEqualTo(new HitLocationDto.Box(3.5, 0, 1.5, 2));
        assertThat(Dtos.defaultTable(current()).totalBox()).isEqualTo(total);

        HitPointsDto quarter = Dtos.hitPoints(true, true, true, 20, list, false,
                new HitLocationDto.Box(6.25, 7.5, 1, 1));
        refused(() -> hitLocations.update(gm, sessionId, quarter),
                HttpStatus.BAD_REQUEST, "Total HP must snap to half cells");
        HitPointsDto onTheArm = Dtos.hitPoints(true, true, true, 20, list, false,
                new HitLocationDto.Box(6.5, 1.5, 1, 1));
        refused(() -> hitLocations.update(gm, sessionId, onTheArm),
                HttpStatus.BAD_REQUEST, "Total HP and Left arm overlap");
    }

    @Test
    void aTableMayHaveARollButtonInItsFigure_besideTheLocationsAndTotalHp() {
        HitLocationTableDto table = Dtos.defaultTable(current());
        assertThat(table.rollBox()).isNull();
        HitLocationDto.Box corner = new HitLocationDto.Box(6, 0, 2, 2);

        hitLocations.update(gm, sessionId, withRollBox(table, corner));
        assertThat(Dtos.defaultTable(current()).rollBox()).isEqualTo(corner);
        hitLocations.update(gm, sessionId, withRollBox(Dtos.defaultTable(current()), null));
        assertThat(Dtos.defaultTable(current()).rollBox()).isNull();

        refused(() -> hitLocations.update(gm, sessionId,
                withRollBox(table, new HitLocationDto.Box(3, 0, 2, 2))),
                HttpStatus.BAD_REQUEST, "the roll button and Head overlap");
        refused(() -> hitLocations.update(gm, sessionId,
                withRollBox(table, new HitLocationDto.Box(1, 0, 1, 1))),
                HttpStatus.BAD_REQUEST, "Total HP and the roll button overlap");
        refused(() -> hitLocations.update(gm, sessionId,
                withRollBox(table, new HitLocationDto.Box(13, 0, 2, 2))),
                HttpStatus.BAD_REQUEST, "the roll button must be inside the 14 by 10 grid");
    }

    @Test
    void hitLocationsAreRolledInTheDiceLogUnlessTheGmSaysOtherwise() {
        HitPointsDto settings = current();
        assertThat(settings.hitRollsInLog()).isTrue();

        hitLocations.update(gm, sessionId, new HitPointsDto(true, true, true, settings.tables(), false, false, false));
        assertThat(current().hitRollsInLog()).isFalse();
        // Settings from a client that does not know the option keep the default.
        hitLocations.update(gm, sessionId, Dtos.hitPoints(true, true, true, settings.tables(), false, false));
        assertThat(current().hitRollsInLog()).isTrue();
    }

    /** The settings with the one table, its roll button at {@code box}. */
    private static HitPointsDto withRollBox(HitLocationTableDto table, HitLocationDto.Box box) {
        return Dtos.hitPoints(true, true, true, List.of(new HitLocationTableDto(table.id(), table.name(), table.rolls(),
                table.locations(), table.totalBox(), box)), false, false);
    }

    @Test
    void theGmEditsReordersAndRemovesLocations() {
        List<HitLocationDto> list = new ArrayList<>(Dtos.defaultTable(current()).locations());
        HitLocationDto head = list.removeLast();
        list.addFirst(new HitLocationDto(head.id(), "Skull", head.rolls(), null));
        list.removeIf(l -> l.name().equals("Chest"));
        list.add(Dtos.hitLocation(null, "Chest and wings", 10, 12));

        BoardEvent event = hitLocations.update(gm, sessionId, Dtos.hitPoints(true, false, true, 20, list));

        assertThat(event.type()).isEqualTo(EventType.HIT_POINTS_CHANGED);
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(current()).isEqualTo(event.hitPoints());
        assertThat(current().enabled()).isTrue();
        assertThat(current().totalHpUsed()).isFalse();
        assertThat(Dtos.defaultTable(current()).locations()).extracting(HitLocationDto::name)
                .containsExactly("Skull", "Right leg", "Left leg", "Abdomen", "Right arm", "Left arm",
                        "Chest and wings");
        assertThat(Dtos.defaultTable(current()).locations().getFirst().id()).isEqualTo(head.id());
    }

    @Test
    void locationsKeepTheirNumbersWhenRenamedOrMovedAndNewOnesGetTheNextOrTheOneAskedFor() {
        assertThat(Dtos.defaultTable(current()).locations()).extracting(HitLocationDto::number)
                .containsExactly(1, 2, 3, 4, 5, 6, 7);
        List<HitLocationDto> list = new ArrayList<>(Dtos.defaultTable(current()).locations());
        HitLocationDto head = list.removeLast();
        list.addFirst(new HitLocationDto(head.id(), "Skull", head.rolls(), null, 99));
        list.removeIf(l -> l.name().equals("Chest"));
        list.add(Dtos.hitLocation(null, "Chest and wings", 10, 12));
        list.add(new HitLocationDto(null, "Tail", RollRange.only(21, 21), null, 4)); // Chest's number, freed
        save(true, 30, list.toArray(HitLocationDto[]::new));

        assertThat(Dtos.defaultTable(current()).locations()).extracting(l -> l.name() + " " + l.number())
                .containsExactly("Skull 7", "Right leg 1", "Left leg 2", "Abdomen 3", "Right arm 5", "Left arm 6",
                        "Chest and wings 8", "Tail 4");

        List<HitLocationDto> twice = new ArrayList<>(Dtos.defaultTable(current()).locations());
        twice.add(new HitLocationDto(null, "Wing", RollRange.only(22, 22), null, 1));
        refused(() -> save(true, 30, twice.toArray(HitLocationDto[]::new)),
                HttpStatus.BAD_REQUEST, "Two hit locations have number 1");
        refused(() -> save(true, 30, new HitLocationDto(null, "Wing", RollRange.only(1, 2), null, 1000)),
                HttpStatus.BAD_REQUEST, "from 1 to 999");
    }

    @Test
    void withoutLocationsOnlyTotalHpCounts() {
        save(true, 20);
        assertThat(Dtos.defaultTable(current()).locations()).isEmpty();
        assertThat(current().totalHpUsed()).isTrue();

        refused(() -> hitLocations.update(gm, sessionId, Dtos.hitPoints(true, false, true, 20, List.of())),
                HttpStatus.BAD_REQUEST, "Total HP or at least one");
        hitLocations.update(gm, sessionId, Dtos.hitPoints(false, false, true, 20, List.of())); // not tracked: fine
    }

    @Test
    void unusedHitLocationsAreKeptForLater() {
        List<HitLocationDto> list = Dtos.defaultTable(current()).locations();
        hitLocations.update(gm, sessionId, Dtos.hitPoints(true, true, false, 20, list));
        assertThat(current().hitLocationsUsed()).isFalse();
        assertThat(Dtos.defaultTable(current()).locations()).isEqualTo(list);

        refused(() -> hitLocations.update(gm, sessionId, Dtos.hitPoints(true, false, false, 20, list)),
                HttpStatus.BAD_REQUEST, "Total HP or at least one");
    }

    @Test
    void theDieSetsTheRollsTheLocationsMayHave() {
        save(true, 100, Dtos.hitLocation(null, "Body", 1, 90), Dtos.hitLocation(null, "Head", 91, 100));
        assertThat(Dtos.die(Dtos.defaultTable(current()))).isEqualTo(100);
        refused(() -> save(true, 6, Dtos.hitLocation(null, "Body", 1, 7)), HttpStatus.BAD_REQUEST, "from 1 to 6");
        refused(() -> save(true, 1), HttpStatus.BAD_REQUEST, "from 2 to 100 sides");
        refused(() -> save(true, 101), HttpStatus.BAD_REQUEST, "from 2 to 100 sides");
    }

    @Test
    void rollsMayLeaveGapsButNotOverlap() {
        save(true, 20, Dtos.hitLocation(null, "Left", 1, 8), Dtos.hitLocation(null, "Right", 13, 20));
        assertThat(Dtos.defaultTable(current()).locations()).hasSize(2);

        refused(() -> save(true, 20, Dtos.hitLocation(null, "Left", 1, 10),
                Dtos.hitLocation(null, "Right", 10, 20)), HttpStatus.BAD_REQUEST, "Left and Right share rolls");
        refused(() -> save(true, 20, Dtos.hitLocation(null, "Odd", 0, 4)), HttpStatus.BAD_REQUEST, "from 1 to 20");
        refused(() -> save(true, 20, Dtos.hitLocation(null, "Odd", 5, 21)), HttpStatus.BAD_REQUEST, "from 1 to 20");
        refused(() -> save(true, 20, Dtos.hitLocation(null, "Odd", 6, 5)), HttpStatus.BAD_REQUEST, "lowest first");
    }

    @Test
    void namesAreChecked() {
        refused(() -> save(true, 20, Dtos.hitLocation(null, " ", 1, 2)), HttpStatus.BAD_REQUEST, "name");
        refused(() -> save(true, 20, Dtos.hitLocation(null, "Arm", 1, 2),
                Dtos.hitLocation(null, " arm ", 3, 4)), HttpStatus.BAD_REQUEST, "two hit locations");
        assertThat(Dtos.defaultTable(current()).locations()).hasSize(7);
    }

    private HitPointsDto withTables(HitLocationTableDto... tables) {
        return Dtos.hitPoints(true, true, true, List.of(tables), false, false);
    }

    @Test
    void tablesHaveTheirOwnDieLocationsAndNumbersAndAreRenamedReorderedAndRemoved() {
        HitLocationTableDto humanoid = Dtos.defaultTable(current());
        assertThat(current().tables()).extracting(HitLocationTableDto::name).containsExactly("Humanoid");
        HitLocationTableDto animal = new HitLocationTableDto(null, "Four-legged animal", HitRoll.only(10), List.of(
                new HitLocationDto(null, "Hind legs", RollRange.only(1, 4), new HitLocationDto.Box(0, 0, 2, 2), 1),
                new HitLocationDto(null, "Head", RollRange.only(5, 10), new HitLocationDto.Box(2, 0, 2, 2), 2)),
                null);
        hitLocations.update(gm, sessionId, withTables(humanoid, animal));
        assertThat(current().tables()).extracting(t -> t.name() + " d" + Dtos.die(t) + " " + t.locations().size())
                .containsExactly("Humanoid d20 7", "Four-legged animal d10 2");
        assertThat(current().tables().getLast().locations()).extracting(HitLocationDto::number).containsExactly(1, 2);

        HitLocationTableDto savedAnimal = current().tables().getLast();
        HitLocationTableDto beast = new HitLocationTableDto(savedAnimal.id(), "Beast", HitRoll.only(10),
                savedAnimal.locations(), null);
        hitLocations.update(gm, sessionId, withTables(beast, Dtos.defaultTable(current())));
        assertThat(current().tables()).extracting(HitLocationTableDto::name).containsExactly("Beast", "Humanoid");
        assertThat(Dtos.defaultTable(current()).id()).isEqualTo(savedAnimal.id());
        assertThat(Dtos.defaultTable(current()).locations()).isEqualTo(savedAnimal.locations());

        hitLocations.update(gm, sessionId, withTables(current().tables().getLast()));
        assertThat(current().tables()).extracting(HitLocationTableDto::id).containsExactly(humanoid.id());
    }

    @Test
    void tableNamesAreCheckedAndATableWithoutIdIsTheOneOfItsName() {
        HitLocationTableDto humanoid = Dtos.defaultTable(current());
        HitLocationTableDto unnamed = new HitLocationTableDto(null, " ", HitRoll.only(20), List.of(), null);
        refused(() -> hitLocations.update(gm, sessionId, withTables(humanoid, unnamed)),
                HttpStatus.BAD_REQUEST, "needs a name");
        HitLocationTableDto twin = new HitLocationTableDto(null, " humanoid ", HitRoll.only(20), List.of(), null);
        refused(() -> hitLocations.update(gm, sessionId, withTables(humanoid, twin)),
                HttpStatus.BAD_REQUEST, "two hit location tables");

        hitLocations.update(gm, sessionId, withTables(new HitLocationTableDto(null, "HUMANOID", HitRoll.only(12),
                humanoid.locations().subList(0, 2), null)));
        assertThat(Dtos.defaultTable(current()).id()).isEqualTo(humanoid.id());
        assertThat(Dtos.defaultTable(current()).name()).isEqualTo("HUMANOID");
        assertThat(Dtos.die(Dtos.defaultTable(current()))).isEqualTo(12);
    }

    @Test
    void aLocationCannotMoveToAnotherTable() {
        HitLocationTableDto humanoid = Dtos.defaultTable(current());
        HitLocationTableDto thief = new HitLocationTableDto(null, "Thief", HitRoll.only(20),
                List.of(humanoid.locations().getFirst()), null);
        refused(() -> hitLocations.update(gm, sessionId, withTables(
                new HitLocationTableDto(humanoid.id(), humanoid.name(), HitRoll.only(20), humanoid.locations(), null),
                thief)),
                HttpStatus.BAD_REQUEST, "Unknown hit location");
    }

    /** A table rolled on in several ways (melee, ranged, ...), each with its own die and range per location. */
    @Nested
    class SeveralHitRolls {

        private final List<HitRoll> meleeAndRanged = List.of(new HitRoll("Melee", 20), new HitRoll("Ranged", 6));

        private static HitLocationDto location(String name, RollRange... ranges) {
            return new HitLocationDto(null, name, Arrays.asList(ranges), null);
        }

        private BoardEvent save(List<HitRoll> rolls, HitLocationDto... locations) {
            return hitLocations.update(gm, sessionId, withTables(new HitLocationTableDto(null, "Humanoid", rolls,
                    List.of(locations), null)));
        }

        @Test
        void eachRollHasItsDieAndEachLocationItsRangeOfEach_orNone() {
            save(List.of(new HitRoll(" Melee ", 20), new HitRoll("Ranged", 6)),
                    location("Legs", new RollRange(1, 8), new RollRange(1, 1)),
                    location("Body", new RollRange(9, 18), new RollRange(2, 6)),
                    location("Head", new RollRange(19, 20), null));

            HitLocationTableDto table = Dtos.defaultTable(current());
            assertThat(table.rolls()).isEqualTo(meleeAndRanged);
            assertThat(table.locations()).extracting(HitLocationDto::name, HitLocationDto::rolls).containsExactly(
                    tuple("Legs", List.of(new RollRange(1, 8), new RollRange(1, 1))),
                    tuple("Body", List.of(new RollRange(9, 18), new RollRange(2, 6))),
                    tuple("Head", Arrays.asList(new RollRange(19, 20), null)));
        }

        @Test
        void theSameRollMayHitAnotherLocationInAnotherRoll_butNotTwoInOne() {
            save(meleeAndRanged, location("Legs", new RollRange(1, 10), new RollRange(4, 6)),
                    location("Head", new RollRange(11, 20), new RollRange(1, 3)));
            assertThat(Dtos.defaultTable(current()).locations()).hasSize(2);

            refused(() -> save(meleeAndRanged, location("Legs", new RollRange(1, 10), new RollRange(1, 4)),
                    location("Head", new RollRange(11, 20), new RollRange(4, 6))),
                    HttpStatus.BAD_REQUEST, "Ranged: Legs and Head share rolls");
            refused(() -> save(meleeAndRanged, location("Legs", new RollRange(1, 10), new RollRange(1, 7))),
                    HttpStatus.BAD_REQUEST, "Ranged: The rolls of Legs must be from 1 to 6");
            refused(() -> save(meleeAndRanged, location("Legs", new RollRange(1, 10))),
                    HttpStatus.BAD_REQUEST, "Legs needs a range, or none, of each hit roll");
            refused(() -> save(meleeAndRanged, new HitLocationDto(null, "Legs", null, null)),
                    HttpStatus.BAD_REQUEST, "Legs needs a range, or none, of each hit roll");
        }

        @Test
        void aTableHasNamedRolls_eachOnADieOfTwoToAHundredSides() {
            refused(() -> save(List.of()), HttpStatus.BAD_REQUEST, "needs a hit roll");
            refused(() -> save(null), HttpStatus.BAD_REQUEST, "needs a hit roll");
            List<HitRoll> six = new ArrayList<>();
            for (int i = 1; i <= 6; i++) {
                six.add(new HitRoll("Roll " + i, 6));
            }
            save(six);
            assertThat(Dtos.defaultTable(current()).rolls()).hasSize(6);

            refused(() -> save(List.of(new HitRoll("Melee", 20), new HitRoll(" ", 6))),
                    HttpStatus.BAD_REQUEST, "Every hit roll needs a name");
            refused(() -> save(List.of(new HitRoll("Melee", 20), new HitRoll(" melee", 6))),
                    HttpStatus.BAD_REQUEST, "two hit rolls called melee");
            refused(() -> save(Arrays.asList(new HitRoll("Melee", 20), null)), HttpStatus.BAD_REQUEST,
                    "Every hit roll needs a name");
            refused(() -> save(List.of(new HitRoll("Melee", 20), new HitRoll("Ranged", 101))),
                    HttpStatus.BAD_REQUEST, "from 2 to 100 sides");
        }

        @Test
        void withOneRollMessagesDoNotNameIt() {
            assertThatThrownBy(() -> save(HitRoll.only(6), location("Legs", new RollRange(1, 4)),
                    location("Head", new RollRange(4, 6))))
                    .isInstanceOfSatisfying(ResponseStatusException.class,
                            e -> assertThat(e.getReason()).isEqualTo("Legs and Head share rolls"));
        }
    }

    /**
     * Tables copied in from a table project's library of bodies: each is added after the campaign's tables when it has
     * none of its name, and nothing else changes.
     */
    @Nested
    class CopyingTables {

        /**
         * A four-legged animal rolled on in two ways, its locations numbered as its file numbers them and placed in its
         * figure, with Total HP and the roll button placed too.
         */
        private static HitLocationTableDto animal(String name) {
            return new HitLocationTableDto(null, name, List.of(new HitRoll("Melee", 10), new HitRoll("Ranged", 6)),
                    List.of(new HitLocationDto(null, "Tail", List.of(new RollRange(1, 2), new RollRange(1, 1)),
                                    new HitLocationDto.Box(11, 4.5, 3, 1.5), 4),
                            new HitLocationDto(null, "Body", List.of(new RollRange(3, 8), new RollRange(2, 5)),
                                    new HitLocationDto.Box(3, 4, 4, 2), 2),
                            new HitLocationDto(null, "Head", Arrays.asList(new RollRange(9, 10), null),
                                    new HitLocationDto.Box(0, 4, 3, 1.5), 9)),
                    new HitLocationDto.Box(0, 0, 4, 1.5), new HitLocationDto.Box(12, 0, 2, 2));
        }

        /** A table of one location on a die of {@code die} sides. */
        private static HitLocationTableDto body(String name, int die) {
            return new HitLocationTableDto(null, name, HitRoll.only(die),
                    List.of(Dtos.hitLocation(null, "Body", 1, die)), null);
        }

        private HitLocations.Added add(HitLocationTableDto... tables) {
            return hitLocations.addTables(gm, sessionId, Arrays.asList(tables));
        }

        /** The table's locations without their ids, as a copy sends them. */
        private static List<HitLocationDto> withoutIds(HitLocationTableDto table) {
            return table.locations().stream()
                    .map(l -> new HitLocationDto(null, l.name(), l.rolls(), l.box(), l.number())).toList();
        }

        @Test
        void aTableTheCampaignLacks_isAddedAfterItsTables_withItsRollsBoxesAndNumberedLocations() {
            HitPointsDto before = current();

            HitLocations.Added added = add(animal(" Beast "));

            HitPointsDto after = current();
            assertThat(added.result().added()).containsExactly("Beast");
            assertThat(added.result().full()).isEmpty();
            assertThat(added.result().hitPoints()).isEqualTo(after);
            assertThat(added.event().type()).isEqualTo(EventType.HIT_POINTS_CHANGED);
            assertThat(added.event().hitPoints()).isEqualTo(after);
            assertThat(after.tables()).extracting(HitLocationTableDto::name).containsExactly("Humanoid", "Beast");
            assertThat(after.tables().getFirst()).isEqualTo(before.tables().getFirst());
            HitLocationTableDto beast = after.tables().getLast();
            assertThat(beast.id()).isNotNull();
            assertThat(beast.rolls()).isEqualTo(animal("Beast").rolls());
            assertThat(beast.totalBox()).isEqualTo(new HitLocationDto.Box(0, 0, 4, 1.5));
            assertThat(beast.rollBox()).isEqualTo(new HitLocationDto.Box(12, 0, 2, 2));
            assertThat(withoutIds(beast)).isEqualTo(animal("Beast").locations());
            assertThat(after).usingRecursiveComparison().ignoringFields("tables").isEqualTo(before);

            StoreProbe.forget(state, sessionId); // read back from the database
            assertThat(current()).isEqualTo(after);
        }

        @Test
        void tablesAreAddedInTheirOrder_afterTheLastEvenWhenTheGmReorderedThem() {
            add(body("Beast", 10));
            hitLocations.update(gm, sessionId, withTables(current().tables().getLast(),
                    current().tables().getFirst()));

            HitLocations.Added added = add(body("Wyrm", 8), body("Bird", 6));

            assertThat(added.result().added()).containsExactly("Wyrm", "Bird");
            assertThat(current().tables()).extracting(HitLocationTableDto::name)
                    .containsExactly("Beast", "Humanoid", "Wyrm", "Bird");
            StoreProbe.forget(state, sessionId);
            assertThat(current().tables()).extracting(t -> t.name() + " d" + Dtos.die(t))
                    .containsExactly("Beast d10", "Humanoid d20", "Wyrm d8", "Bird d6");
        }

        @ParameterizedTest
        @ValueSource(strings = {"Humanoid", "humanoid", " HUMANOID  "})
        void aTableOfANameTheCampaignHas_isLeftOut_andChangesNothing(String name) {
            HitPointsDto before = current();

            HitLocations.Added added = add(body(name, 6));

            assertThat(added.result().added()).isEmpty();
            assertThat(added.result().full()).isEmpty();
            assertThat(added.result().hitPoints()).isEqualTo(before);
            assertThat(added.event()).as("nothing changed, nothing to send").isNull();
            assertThat(current()).isEqualTo(before);
        }

        /** A table left out is not checked beyond its name: it would change nothing, so it is no reason to refuse. */
        @Test
        void aTableLeftOutIsNotChecked_butTheOthersAreAdded() {
            HitLocationTableDto broken = new HitLocationTableDto(null, "humanoid", HitRoll.only(1), null, null);

            HitLocations.Added added = add(broken, body("Beast", 10));

            assertThat(added.result().added()).containsExactly("Beast");
            assertThat(Dtos.die(Dtos.defaultTable(current()))).isEqualTo(20);
        }

        @Test
        void ofANameGivenTwice_theFirstIsAdded() {
            HitLocations.Added added = add(body("Beast", 10), body(" beast ", 6));

            assertThat(added.result().added()).containsExactly("Beast");
            assertThat(added.result().full()).isEmpty();
            assertThat(current().tables()).extracting(t -> t.name() + " d" + Dtos.die(t))
                    .containsExactly("Humanoid d20", "Beast d10");
        }

        @Test
        void aCampaignHasAtMostTwelve_theTablesPastThemAreLeftOutAsFull() {
            HitLocationTableDto[] bodies = IntStream.rangeClosed(1, 13).mapToObj(i -> body("Body " + i, 6))
                    .toArray(HitLocationTableDto[]::new);

            HitLocations.Added added = add(bodies);

            assertThat(added.result().added()).hasSize(11).startsWith("Body 1").endsWith("Body 11");
            assertThat(added.result().full()).containsExactly("Body 12", "Body 13");
            assertThat(added.event()).isNotNull();
            assertThat(current().tables()).hasSize(HitLocations.MAX_TABLES);

            HitPointsDto full = current();
            HitLocations.Added none = add(body("Body 14", 6), body("body 1", 6), body("Body 14", 6));
            assertThat(none.result().added()).isEmpty();
            assertThat(none.result().full()).as("once each; one the campaign has is no loss")
                    .containsExactly("Body 14");
            assertThat(none.event()).isNull();
            assertThat(current()).isEqualTo(full);
        }

        @Test
        void anInvalidTableIsRefusedAsWhenTheGmSavesIt_andNothingIsAdded() {
            HitLocationTableDto shared = new HitLocationTableDto(null, "Wyrm", HitRoll.only(10), List.of(
                    Dtos.hitLocation(null, "Tail", 1, 6), Dtos.hitLocation(null, "Head", 6, 10)), null);
            HitLocationTableDto foreign = new HitLocationTableDto(null, "Thief", HitRoll.only(20),
                    List.of(Dtos.defaultTable(current()).locations().getFirst()), null);
            HitPointsDto before = current();

            refused(() -> add(body("Beast", 10), shared), HttpStatus.BAD_REQUEST, "Tail and Head share rolls");
            refused(() -> add(body("Beast", 101)), HttpStatus.BAD_REQUEST, "from 2 to 100 sides");
            refused(() -> add(new HitLocationTableDto(null, "Beast", HitRoll.only(6), null, null)),
                    HttpStatus.BAD_REQUEST, "The hit locations of Beast are required");
            refused(() -> add(body(" ", 6)), HttpStatus.BAD_REQUEST, "Every hit location table needs a name");
            refused(() -> add((HitLocationTableDto) null), HttpStatus.BAD_REQUEST,
                    "Every hit location table needs a name");
            refused(() -> add(body("x".repeat(41), 6)), HttpStatus.BAD_REQUEST, "at most 40 characters");
            refused(() -> add(foreign), HttpStatus.BAD_REQUEST, "Unknown hit location");
            refused(() -> hitLocations.addTables(gm, sessionId, null), HttpStatus.BAD_REQUEST,
                    "Hit location tables are required");
            assertThat(current()).isEqualTo(before);
        }

        @Test
        void onlyTheGmMayCopyTables() {
            refused(() -> hitLocations.addTables(player, sessionId, List.of(body("Beast", 10))),
                    HttpStatus.FORBIDDEN, "Only the game master");
            assertThat(current().tables()).hasSize(1);
        }
    }

    @Test
    void onlyTheGmMayEditAndOnlyTheirOwnCampaignsLocations() {
        refused(() -> hitLocations.update(player, sessionId, current()), HttpStatus.FORBIDDEN, "Only the game master");

        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "Mallory"), null);
        UUID foreign = Dtos.defaultTable(board(snapshots, new ParticipantPrincipal(other.participantId(),
                other.sessionId(), Role.GM), other.sessionId()).hitPoints()).locations().getFirst().id();
        refused(() -> save(true, 20, Dtos.hitLocation(foreign, "Stolen", 1, 2)),
                HttpStatus.BAD_REQUEST, "Unknown hit location");
        assertThat(Dtos.defaultTable(current()).locations()).hasSize(7);
    }
}
