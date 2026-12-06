package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.GearEffects.ArmorChange;
import se.eris.rrpg.remoterpg.domain.GearEffects.SkillChange;
import se.eris.rrpg.remoterpg.domain.GearEffects.StatChange;
import se.eris.rrpg.remoterpg.domain.HitRoll;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.CampaignStatDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.HitLocationDto;
import se.eris.rrpg.remoterpg.dto.HitLocationTableDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignGearRequest;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignGears;
import se.eris.rrpg.remoterpg.service.CampaignStats;
import se.eris.rrpg.remoterpg.service.HitLocations;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.params.provider.Arguments.arguments;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/**
 * What a campaign's stats, hit location tables and gear library refuse, and why; a refused change leaves what the
 * campaign had.
 */
@ApplicationTest
class CampaignSetupLimitsTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignStats campaignStats;
    @Autowired
    HitLocations hitLocations;
    @Autowired
    CampaignGears campaignGears;

    ParticipantPrincipal gm;
    UUID sessionId;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Setup campaign", "GM"), null);
        sessionId = info.sessionId();
        gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
    }

    private static CampaignStatDto stat(String name, String abbreviation) {
        return new CampaignStatDto(null, name, abbreviation);
    }

    @Nested
    class Stats {

        static Stream<Arguments> refusedStats() {
            return Stream.of(
                    arguments(IntStream.range(0, 25).mapToObj(i -> stat("Stat " + i, "S" + i)).toList(),
                            "A campaign can have at most 24 stats"),
                    arguments(List.of(stat(" ", "STR")), "Every stat needs a name"),
                    arguments(List.of(stat("x".repeat(41), "STR")), "Stat names can be at most 40 characters"),
                    arguments(List.of(stat("Strength", "STR"), stat("STRENGTH", "ST")),
                            "There are two stats called STRENGTH"),
                    arguments(List.of(stat("Strength", " ")), "Every stat needs an abbreviation"),
                    arguments(List.of(stat("Strength", "STRENGTHS")), "Stat abbreviations can be at most 8 characters"),
                    arguments(List.of(stat("Strength", "STR"), stat("Stamina", "str")),
                            "Two stats have the abbreviation str"),
                    arguments(List.of(new CampaignStatDto(UUID.randomUUID(), "Strength", "STR")), "Unknown stat"));
        }

        @ParameterizedTest
        @MethodSource("refusedStats")
        void areRefusedWhenTheyBreakTheRules(List<CampaignStatDto> stats, String why) {
            List<CampaignStatDto> before = campaignStats.list(sessionId);

            refused(() -> campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(stats, null, null, null), null),
                    HttpStatus.BAD_REQUEST, why);
            assertThat(campaignStats.list(sessionId)).isEqualTo(before);
        }

        @Test
        void areRequired() {
            refused(() -> campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(null, null, null, null), null),
                    HttpStatus.BAD_REQUEST, "Stats are required");
        }

        @Test
        void rollDerivedValuesOnTheTablesOfAtMost10Projects() {
            List<UUID> projects = IntStream.range(0, 11).mapToObj(i -> UUID.randomUUID()).toList();

            refused(() -> campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(
                    campaignStats.list(sessionId), null, List.of(), projects), null),
                    HttpStatus.BAD_REQUEST, "Derived values can roll on the tables of at most 10 projects");
        }
    }

    @Nested
    class HitLocationTables {

        private HitLocationTableDto table(String name, List<HitLocationDto> locations) {
            return new HitLocationTableDto(null, name, HitRoll.only(20), locations, null);
        }

        private void update(List<HitLocationTableDto> tables) {
            hitLocations.update(gm, sessionId, Dtos.hitPoints(true, true, true, tables, false, false));
        }

        @Test
        void areRequired() {
            refused(() -> update(null), HttpStatus.BAD_REQUEST, "Hit location tables are required");
        }

        @Test
        void areAtMost12_eachNamedInAtMost40Characters() {
            List<HitLocationTableDto> thirteen = IntStream.range(0, 13)
                    .mapToObj(i -> table("Table " + i, HitLocations.DEFAULTS)).toList();

            refused(() -> update(thirteen),
                    HttpStatus.BAD_REQUEST, "A campaign can have at most 12 hit location tables");
            refused(() -> update(List.of(table("x".repeat(41), HitLocations.DEFAULTS))),
                    HttpStatus.BAD_REQUEST, "Hit location table names can be at most 40 characters");
        }

        @Test
        void needTheirLocations_atMost24_eachNamedInAtMost40Characters() {
            List<HitLocationDto> many = IntStream.range(0, 25)
                    .mapToObj(i -> Dtos.hitLocation(null, "Spot " + i, 1, 1)).toList();

            refused(() -> update(List.of(table("Humanoid", null))),
                    HttpStatus.BAD_REQUEST, "The hit locations of Humanoid are required");
            refused(() -> update(List.of(table("Humanoid", many))),
                    HttpStatus.BAD_REQUEST, "A table can have at most 24 hit locations");
            refused(() -> update(List.of(table("Humanoid", List.of(Dtos.hitLocation(null, "x".repeat(41), 1, 20))))),
                    HttpStatus.BAD_REQUEST, "Hit location names can be at most 40 characters");
        }

        @Test
        void haveAtMost6HitRolls_eachNamedInAtMost40Characters() {
            List<HitRoll> seven = IntStream.rangeClosed(1, 7).mapToObj(i -> new HitRoll("Roll " + i, 6)).toList();

            refused(() -> update(List.of(new HitLocationTableDto(null, "Humanoid", seven, List.of(), null))),
                    HttpStatus.BAD_REQUEST, "A hit location table can have at most 6 hit rolls");
            refused(() -> update(List.of(new HitLocationTableDto(null, "Humanoid",
                    List.of(new HitRoll("Melee", 20), new HitRoll("x".repeat(41), 6)), List.of(), null))),
                    HttpStatus.BAD_REQUEST, "Hit roll names can be at most 40 characters");
        }

        @Test
        void areKnownWhenNamedById() {
            refused(() -> update(List.of(new HitLocationTableDto(UUID.randomUUID(), "Humanoid", HitRoll.only(20),
                    HitLocations.DEFAULTS, null))), HttpStatus.BAD_REQUEST, "Unknown hit location table");
        }
    }

    @Nested
    class Gear {

        private static GearDto piece(String name) {
            return new GearDto(null, name, null, List.of(), List.of(), List.of());
        }

        private static GearDto weapon(String damage, Integer durability, Integer durabilityMax) {
            return Dtos.gear(null, "Sword", null, List.of(), List.of(), List.of(), true, damage, durability,
                    durabilityMax);
        }

        static Stream<Arguments> refusedGear() {
            UUID unknownStat = UUID.randomUUID();
            List<GearDto> many = new ArrayList<>(IntStream.range(0, 101).mapToObj(i -> piece("Piece " + i)).toList());
            return Stream.of(
                    arguments(many, "There can be at most 100 pieces of gear"),
                    arguments(List.of(piece(" ")), "Every piece of gear needs a name"),
                    arguments(List.of(piece("x".repeat(41))), "Gear names can be at most 40 characters"),
                    arguments(List.of(piece("Rope"), piece("ROPE")), "There are two pieces of gear called ROPE"),
                    arguments(List.of(new GearDto(null, "Helmet", null,
                            List.of(new ArmorChange(0, 2)), List.of(), List.of())),
                            "The armor of Helmet must be at every location or at hit locations numbered from 1 to 999"),
                    arguments(List.of(new GearDto(null, "Helmet", null,
                            List.of(new ArmorChange(1, 2), new ArmorChange(1, 3)), List.of(), List.of())),
                            "The armor of Helmet must be at every location"),
                    arguments(List.of(new GearDto(null, "Ring", null,
                            List.of(), List.of(new StatChange(unknownStat, 1)), List.of())),
                            "Ring changes an unknown stat, or a stat twice"),
                    arguments(List.of(new GearDto(null, "Boots", null,
                            List.of(), List.of(), List.of(new SkillChange("Sneak", 5), new SkillChange("sneak", 5)))),
                            "Boots changes a skill without a name, or a skill twice"),
                    arguments(List.of(new GearDto(null, "Boots", null,
                            List.of(), List.of(), List.of(new SkillChange(" ", 5)))),
                            "Boots changes a skill without a name, or a skill twice"),
                    arguments(List.of(weapon("1D8".repeat(14), null, null)),
                            "The damage of Sword can be at most 40 characters"),
                    arguments(List.of(weapon("1D8", null, 1000)), "The durability of Sword must be from 0 to 999"),
                    arguments(List.of(weapon("1D8", 13, 12)), "The durability left of Sword must be from 0 to its max"),
                    arguments(List.of(weapon("1D8", 3, null)), "The durability left of Sword must be from 0 to its max"),
                    arguments(List.of(new GearDto(UUID.randomUUID(), "Rope", null, List.of(), List.of(), List.of())),
                            "Unknown gear"));
        }

        @ParameterizedTest
        @MethodSource("refusedGear")
        void isRefusedWhenItBreaksTheRules(List<GearDto> gear, String why) {
            refused(() -> campaignGears.update(gm, sessionId, new UpdateCampaignGearRequest(gear)),
                    HttpStatus.BAD_REQUEST, why);
            assertThat(campaignGears.list(sessionId)).isEmpty();
        }

        @Test
        void isRequired() {
            refused(() -> campaignGears.update(gm, sessionId, new UpdateCampaignGearRequest(null)),
                    HttpStatus.BAD_REQUEST, "The gear is required");
        }
    }
}
