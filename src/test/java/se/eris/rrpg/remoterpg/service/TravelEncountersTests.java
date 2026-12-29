package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TravelEncounter;
import se.eris.rrpg.remoterpg.domain.TravelRules;
import se.eris.rrpg.remoterpg.domain.TravelTerrain;
import se.eris.rrpg.remoterpg.domain.TravelVegetation;
import se.eris.rrpg.remoterpg.domain.TravelWay;
import se.eris.rrpg.remoterpg.dto.EncounterDto;
import se.eris.rrpg.remoterpg.dto.TravelCommand;
import se.eris.rrpg.remoterpg.generator.engine.RollBudget;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.Arrays;
import java.util.Collections;
import java.util.Iterator;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** What is met where, and how the rolls decide it. */
class TravelEncountersTests {

    private static final TravelCommand ROUTE = new TravelCommand(List.of(1), TravelWay.FOOT, null);

    private final ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);
    private final TravelMaps travelMaps = mock(TravelMaps.class);
    private final CampaignTables tables = mock(CampaignTables.class);

    @ParameterizedTest
    @CsvSource({"HILLS, FOREST, 3", "HILLS, GRASSLAND, 2", "PLAIN, FOREST, 3", "PLAIN, GRASSLAND, 1"})
    void whatGrowsThereGoesBeforeTheTerrain_andThatBeforeAnywhere(TravelTerrain ground, TravelVegetation growing,
                                                                 int percent) {
        TravelRules rules = new TravelRules(null, null, List.of(encounter(null, null, 1),
                encounter(TravelTerrain.HILLS, null, 2), encounter(null, TravelVegetation.FOREST, 3)));
        assertThat(rules.encounterIn(ground, growing).percent()).isEqualTo(percent);
    }

    @Test
    void whereNoneIsFor_nothingIsMet() {
        TravelRules rules = new TravelRules(null, null, List.of(encounter(TravelTerrain.SEA, null, 100)));
        assertThat(rules.encounterIn(TravelTerrain.PLAIN, TravelVegetation.NONE)).isNull();
    }

    @Test
    void oneRollAHex_metUpToItsChance() {
        hexes(encounter(null, null, 17), null, encounter(null, null, 17), encounter(null, null, 17));
        assertThat(rolling(18, 17, 1)).extracting(EncounterDto::hexes).containsExactly(3, 4);
    }

    @Test
    void aLongRouteStopsRollingAfterTheFirstOnes() {
        hexes(Collections.nCopies(500, encounter(null, null, 100)).toArray(TravelEncounter[]::new));
        assertThat(rolling(IntStream.generate(() -> 1).limit(500).toArray())).hasSize(TravelEncounters.MAX_MET);
    }

    @ParameterizedTest
    @CsvSource({"499, 499", "500, 500", "501, 500", "9000, 500"})
    void whatALongTableSaysIsCut(int length, int told) {
        hexes(new TravelEncounter(null, null, 100, UUID.randomUUID(), "Wolves"));
        when(tables.rollTable(any(), any(), any(), any(), any(), any())).thenReturn("x".repeat(length));
        assertThat(rolling(1)).singleElement().satisfies(met -> assertThat(met.what()).hasSize(told));
    }

    @Test
    void onceTheTimeIsUp_noMoreAreRolled() {
        hexes(Collections.nCopies(5, new TravelEncounter(null, null, 100, UUID.randomUUID(), "Wolves"))
                .toArray(TravelEncounter[]::new));
        when(tables.rollTable(any(), any(), any(), any(), any(), any())).thenAnswer(call -> {
            RollBudget.Output output = call.getArgument(4);
            output.spend("Wolves", Integer.MAX_VALUE);
            return "never said";
        });
        assertThat(rolling(1, 1, 1, 1, 1)).singleElement()
                .satisfies(met -> assertThat(met.problem()).contains("Wolves could not be rolled"));
    }

    private List<EncounterDto> rolling(int... rolls) {
        Iterator<Integer> next = Arrays.stream(rolls).iterator();
        return new TravelEncounters(travelMaps, tables, next::next).roll(gm, gm.sessionId(), UUID.randomUUID(), ROUTE);
    }

    private void hexes(TravelEncounter... encounters) {
        when(travelMaps.encountersOn(any(), any(), any(), any())).thenReturn(Arrays.asList(encounters));
    }

    private static TravelEncounter encounter(TravelTerrain terrain, TravelVegetation vegetation, int percent) {
        return new TravelEncounter(terrain, vegetation, percent, null, null);
    }
}
