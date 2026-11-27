package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.HitLocationDto;
import se.eris.rrpg.remoterpg.dto.HitLocationTableDto;
import se.eris.rrpg.remoterpg.dto.HitPointsDto;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.HitLocations;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The campaign's hit point settings: Total HP and the hit locations with their d20 rolls. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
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

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Hit points", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        SessionInfo p = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);
    }

    private HitPointsDto current() {
        return snapshots.snapshot(gm, sessionId).hitPoints();
    }

    private BoardEvent save(boolean enabled, int die, HitLocationDto... locations) {
        return hitLocations.update(gm, sessionId, new HitPointsDto(enabled, true, true, die, List.of(locations)));
    }

    @Test
    void aNewCampaignHasTotalHpAndAHumanoidOnD20WithoutTrackingHitPoints() {
        HitPointsDto hitPoints = snapshots.snapshot(player, sessionId).hitPoints();
        assertThat(hitPoints.enabled()).isFalse();
        assertThat(hitPoints.totalHpUsed()).isTrue();
        assertThat(hitPoints.defaultTable().die()).isEqualTo(20);
        assertThat(hitPoints.defaultTable().locations())
                .extracting(l -> l.name() + " " + l.rollFrom() + "-" + l.rollTo())
                .containsExactly("Right leg 1-3", "Left leg 4-6", "Abdomen 7-9", "Chest 10-12", "Right arm 13-15",
                        "Left arm 16-18", "Head 19-20");
    }

    @Test
    void theDefaultLocationsFormAFigureAndTheGmMovesTheBoxesWithinTheGrid() {
        assertThat(current().defaultTable().locations()).allSatisfy(l -> assertThat(l.box()).isNotNull());
        assertThat(current().defaultTable().locations().getLast().box()).isEqualTo(new HitLocationDto.Box(3, 0, 2, 2));

        List<HitLocationDto> list = new ArrayList<>(current().defaultTable().locations());
        HitLocationDto head = list.removeLast();
        list.add(new HitLocationDto(head.id(), head.name(), head.rollFrom(), head.rollTo(), new HitLocationDto.Box(6, 8, 2, 2)));
        list.set(0, new HitLocationDto(list.getFirst().id(), "Right leg", 1, 3, null));
        hitLocations.update(gm, sessionId, new HitPointsDto(true, true, true, 20, list));
        assertThat(current().defaultTable().locations().getLast().box()).isEqualTo(new HitLocationDto.Box(6, 8, 2, 2));
        assertThat(current().defaultTable().locations().getFirst().box()).isNull();

        list.set(0, new HitLocationDto(list.getFirst().id(), "Right leg", 1, 3, new HitLocationDto.Box(13, 9, 2, 1)));
        assertThatThrownBy(() -> hitLocations.update(gm, sessionId, new HitPointsDto(true, true, true, 20, list)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("inside the 14 by 10 grid");
        list.set(0, new HitLocationDto(list.getFirst().id(), "Right leg", 1, 3, new HitLocationDto.Box(6, 9, 2, 1)));
        assertThatThrownBy(() -> hitLocations.update(gm, sessionId, new HitPointsDto(true, true, true, 20, list)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Right leg and Head overlap");
    }

    @Test
    void boxesSnapToHalfCellsAndTotalHpHasABoxOfItsOwn() {
        assertThat(current().defaultTable().totalBox()).isEqualTo(new HitLocationDto.Box(0, 0, 2, 2));

        List<HitLocationDto> list = new ArrayList<>(current().defaultTable().locations());
        HitLocationDto head = list.removeLast();
        list.add(new HitLocationDto(head.id(), head.name(), head.rollFrom(), head.rollTo(),
                new HitLocationDto.Box(3.5, 0, 1.5, 2)));
        HitLocationDto.Box total = new HitLocationDto.Box(6, 7.5, 2, 2.5);
        hitLocations.update(gm, sessionId, new HitPointsDto(true, true, true, 20, list, false, total));
        assertThat(current().defaultTable().locations().getLast().box()).isEqualTo(new HitLocationDto.Box(3.5, 0, 1.5, 2));
        assertThat(current().defaultTable().totalBox()).isEqualTo(total);

        HitPointsDto quarter = new HitPointsDto(true, true, true, 20, list, false,
                new HitLocationDto.Box(6.25, 7.5, 1, 1));
        assertThatThrownBy(() -> hitLocations.update(gm, sessionId, quarter))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Total HP must snap to half cells");
        HitPointsDto onTheArm = new HitPointsDto(true, true, true, 20, list, false,
                new HitLocationDto.Box(6.5, 1.5, 1, 1));
        assertThatThrownBy(() -> hitLocations.update(gm, sessionId, onTheArm))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Total HP and Left arm overlap");
    }

    @Test
    void aTableMayHaveARollButtonInItsFigure_besideTheLocationsAndTotalHp() {
        HitLocationTableDto table = current().defaultTable();
        assertThat(table.rollBox()).isNull();
        HitLocationDto.Box corner = new HitLocationDto.Box(6, 0, 2, 2);

        hitLocations.update(gm, sessionId, withRollBox(table, corner));
        assertThat(current().defaultTable().rollBox()).isEqualTo(corner);
        hitLocations.update(gm, sessionId, withRollBox(current().defaultTable(), null));
        assertThat(current().defaultTable().rollBox()).isNull();

        assertThatThrownBy(() -> hitLocations.update(gm, sessionId,
                withRollBox(table, new HitLocationDto.Box(3, 0, 2, 2))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("the roll button and Head overlap");
        assertThatThrownBy(() -> hitLocations.update(gm, sessionId,
                withRollBox(table, new HitLocationDto.Box(1, 0, 1, 1))))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("Total HP and the roll button overlap");
        assertThatThrownBy(() -> hitLocations.update(gm, sessionId,
                withRollBox(table, new HitLocationDto.Box(13, 0, 2, 2))))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("the roll button must be inside the 14 by 10 grid");
    }

    @Test
    void hitLocationsAreRolledInTheDiceLogUnlessTheGmSaysOtherwise() {
        HitPointsDto settings = current();
        assertThat(settings.hitRollsInLog()).isTrue();

        hitLocations.update(gm, sessionId, new HitPointsDto(true, true, true, settings.tables(), false, false, false));
        assertThat(current().hitRollsInLog()).isFalse();
        // Settings from a client that does not know the option keep the default.
        hitLocations.update(gm, sessionId, new HitPointsDto(true, true, true, settings.tables(), false, false));
        assertThat(current().hitRollsInLog()).isTrue();
    }

    /** The settings with the one table, its roll button at {@code box}. */
    private static HitPointsDto withRollBox(HitLocationTableDto table, HitLocationDto.Box box) {
        return new HitPointsDto(true, true, true, List.of(new HitLocationTableDto(table.id(), table.name(),
                table.die(), table.locations(), table.totalBox(), box)), false, false);
    }

    @Test
    void theGmEditsReordersAndRemovesLocations() {
        List<HitLocationDto> list = new ArrayList<>(current().defaultTable().locations());
        HitLocationDto head = list.removeLast();
        list.addFirst(new HitLocationDto(head.id(), "Skull", head.rollFrom(), head.rollTo()));
        list.removeIf(l -> l.name().equals("Chest"));
        list.add(new HitLocationDto(null, "Chest and wings", 10, 12));

        BoardEvent event = hitLocations.update(gm, sessionId, new HitPointsDto(true, false, true, 20, list));

        assertThat(event.type()).isEqualTo(EventType.HIT_POINTS_CHANGED);
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(current()).isEqualTo(event.hitPoints());
        assertThat(current().enabled()).isTrue();
        assertThat(current().totalHpUsed()).isFalse();
        assertThat(current().defaultTable().locations()).extracting(HitLocationDto::name)
                .containsExactly("Skull", "Right leg", "Left leg", "Abdomen", "Right arm", "Left arm",
                        "Chest and wings");
        assertThat(current().defaultTable().locations().getFirst().id()).isEqualTo(head.id());
    }

    @Test
    void locationsKeepTheirNumbersWhenRenamedOrMovedAndNewOnesGetTheNextOrTheOneAskedFor() {
        assertThat(current().defaultTable().locations()).extracting(HitLocationDto::number).containsExactly(1, 2, 3, 4, 5, 6, 7);
        List<HitLocationDto> list = new ArrayList<>(current().defaultTable().locations());
        HitLocationDto head = list.removeLast();
        list.addFirst(new HitLocationDto(head.id(), "Skull", head.rollFrom(), head.rollTo(), null, 99));
        list.removeIf(l -> l.name().equals("Chest"));
        list.add(new HitLocationDto(null, "Chest and wings", 10, 12));
        list.add(new HitLocationDto(null, "Tail", 21, 21, null, 4)); // Chest's number, freed
        save(true, 30, list.toArray(HitLocationDto[]::new));

        assertThat(current().defaultTable().locations()).extracting(l -> l.name() + " " + l.number())
                .containsExactly("Skull 7", "Right leg 1", "Left leg 2", "Abdomen 3", "Right arm 5", "Left arm 6",
                        "Chest and wings 8", "Tail 4");

        List<HitLocationDto> twice = new ArrayList<>(current().defaultTable().locations());
        twice.add(new HitLocationDto(null, "Wing", 22, 22, null, 1));
        assertThatThrownBy(() -> save(true, 30, twice.toArray(HitLocationDto[]::new)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Two hit locations have number 1");
        assertThatThrownBy(() -> save(true, 30, new HitLocationDto(null, "Wing", 1, 2, null, 1000)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("from 1 to 999");
    }

    @Test
    void withoutLocationsOnlyTotalHpCounts() {
        save(true, 20);
        assertThat(current().defaultTable().locations()).isEmpty();
        assertThat(current().totalHpUsed()).isTrue();

        assertThatThrownBy(() -> hitLocations.update(gm, sessionId, new HitPointsDto(true, false, true, 20, List.of())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Total HP or at least one");
        hitLocations.update(gm, sessionId, new HitPointsDto(false, false, true, 20, List.of())); // not tracked: fine
    }

    @Test
    void unusedHitLocationsAreKeptForLater() {
        List<HitLocationDto> list = current().defaultTable().locations();
        hitLocations.update(gm, sessionId, new HitPointsDto(true, true, false, 20, list));
        assertThat(current().hitLocationsUsed()).isFalse();
        assertThat(current().defaultTable().locations()).isEqualTo(list);

        assertThatThrownBy(() -> hitLocations.update(gm, sessionId, new HitPointsDto(true, false, false, 20, list)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Total HP or at least one");
    }

    @Test
    void theDieSetsTheRollsTheLocationsMayHave() {
        save(true, 100, new HitLocationDto(null, "Body", 1, 90), new HitLocationDto(null, "Head", 91, 100));
        assertThat(current().defaultTable().die()).isEqualTo(100);
        assertThatThrownBy(() -> save(true, 6, new HitLocationDto(null, "Body", 1, 7)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("from 1 to 6");
        assertThatThrownBy(() -> save(true, 1))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("from 2 to 100 sides");
        assertThatThrownBy(() -> save(true, 101))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("from 2 to 100 sides");
    }

    @Test
    void rollsMayLeaveGapsButNotOverlap() {
        save(true, 20, new HitLocationDto(null, "Left", 1, 8), new HitLocationDto(null, "Right", 13, 20));
        assertThat(current().defaultTable().locations()).hasSize(2);

        assertThatThrownBy(() -> save(true, 20, new HitLocationDto(null, "Left", 1, 10),
                new HitLocationDto(null, "Right", 10, 20)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Left and Right share rolls");
        assertThatThrownBy(() -> save(true, 20, new HitLocationDto(null, "Odd", 0, 4)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("from 1 to 20");
        assertThatThrownBy(() -> save(true, 20, new HitLocationDto(null, "Odd", 5, 21)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("from 1 to 20");
        assertThatThrownBy(() -> save(true, 20, new HitLocationDto(null, "Odd", 6, 5)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("lowest first");
    }

    @Test
    void namesAreChecked() {
        assertThatThrownBy(() -> save(true, 20, new HitLocationDto(null, " ", 1, 2)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("name");
        assertThatThrownBy(() -> save(true, 20, new HitLocationDto(null, "Arm", 1, 2),
                new HitLocationDto(null, " arm ", 3, 4)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("two hit locations");
        assertThat(current().defaultTable().locations()).hasSize(7);
    }

    private HitPointsDto withTables(HitLocationTableDto... tables) {
        return new HitPointsDto(true, true, true, List.of(tables), false, false);
    }

    @Test
    void tablesHaveTheirOwnDieLocationsAndNumbersAndAreRenamedReorderedAndRemoved() {
        HitLocationTableDto humanoid = current().defaultTable();
        assertThat(current().tables()).extracting(HitLocationTableDto::name).containsExactly("Humanoid");
        HitLocationTableDto animal = new HitLocationTableDto(null, "Four-legged animal", 10, List.of(
                new HitLocationDto(null, "Hind legs", 1, 4, new HitLocationDto.Box(0, 0, 2, 2), 1),
                new HitLocationDto(null, "Head", 5, 10, new HitLocationDto.Box(2, 0, 2, 2), 2)),
                null);
        hitLocations.update(gm, sessionId, withTables(humanoid, animal));
        assertThat(current().tables()).extracting(t -> t.name() + " d" + t.die() + " " + t.locations().size())
                .containsExactly("Humanoid d20 7", "Four-legged animal d10 2");
        assertThat(current().tables().getLast().locations()).extracting(HitLocationDto::number).containsExactly(1, 2);

        HitLocationTableDto savedAnimal = current().tables().getLast();
        HitLocationTableDto beast = new HitLocationTableDto(savedAnimal.id(), "Beast", 10, savedAnimal.locations(),
                null);
        hitLocations.update(gm, sessionId, withTables(beast, current().defaultTable()));
        assertThat(current().tables()).extracting(HitLocationTableDto::name).containsExactly("Beast", "Humanoid");
        assertThat(current().defaultTable().id()).isEqualTo(savedAnimal.id());
        assertThat(current().defaultTable().locations()).isEqualTo(savedAnimal.locations());

        hitLocations.update(gm, sessionId, withTables(current().tables().getLast()));
        assertThat(current().tables()).extracting(HitLocationTableDto::id).containsExactly(humanoid.id());
    }

    @Test
    void tableNamesAreCheckedAndATableWithoutIdIsTheOneOfItsName() {
        HitLocationTableDto humanoid = current().defaultTable();
        HitLocationTableDto unnamed = new HitLocationTableDto(null, " ", 20, List.of(), null);
        assertThatThrownBy(() -> hitLocations.update(gm, sessionId, withTables(humanoid, unnamed)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("needs a name");
        HitLocationTableDto twin = new HitLocationTableDto(null, " humanoid ", 20, List.of(), null);
        assertThatThrownBy(() -> hitLocations.update(gm, sessionId, withTables(humanoid, twin)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("two hit location tables");

        hitLocations.update(gm, sessionId, withTables(new HitLocationTableDto(null, "HUMANOID", 12,
                humanoid.locations().subList(0, 2), null)));
        assertThat(current().defaultTable().id()).isEqualTo(humanoid.id());
        assertThat(current().defaultTable().name()).isEqualTo("HUMANOID");
        assertThat(current().defaultTable().die()).isEqualTo(12);
    }

    @Test
    void aLocationCannotMoveToAnotherTable() {
        HitLocationTableDto humanoid = current().defaultTable();
        HitLocationTableDto thief = new HitLocationTableDto(null, "Thief", 20,
                List.of(humanoid.locations().getFirst()), null);
        assertThatThrownBy(() -> hitLocations.update(gm, sessionId, withTables(
                new HitLocationTableDto(humanoid.id(), humanoid.name(), 20, humanoid.locations(), null), thief)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Unknown hit location");
    }

    @Test
    void onlyTheGmMayEditAndOnlyTheirOwnCampaignsLocations() {
        assertThatThrownBy(() -> hitLocations.update(player, sessionId, current()))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");

        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "Mallory"));
        UUID foreign = snapshots.snapshot(new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM),
                other.sessionId()).hitPoints().defaultTable().locations().getFirst().id();
        assertThatThrownBy(() -> save(true, 20, new HitLocationDto(foreign, "Stolen", 1, 2)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Unknown hit location");
        assertThat(current().defaultTable().locations()).hasSize(7);
    }
}
