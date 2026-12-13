package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.service.PastSessionGroups.Group;
import se.eris.rrpg.remoterpg.service.PastSessionGroups.Happened;
import se.eris.rrpg.remoterpg.service.PastSessionGroups.Planned;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * How rolls and fights fall into past sessions: into the planned sessions first, from two hours before each starts to
 * two hours after it ends, and what is left over parted where nothing happened for more than four hours.
 */
class PastSessionGroupsTests {

    private static final Instant DAY = Instant.parse("2026-12-20T00:00:00Z");

    private static Instant at(String time) {
        return Instant.parse("2026-12-20T" + time + ":00Z");
    }

    private static Happened roll(String time) {
        return new Happened(at(time), false);
    }

    private static Happened fight(String time) {
        return new Happened(at(time), true);
    }

    @Test
    void nothingHappenedAndNothingPlanned_isNoSession() {
        assertThat(PastSessionGroups.group(List.of(), List.of())).isEmpty();
    }

    @Test
    void rollsWithLessThanFourHoursBetweenThemAreOneSession_andMoreParts() {
        List<Group> groups = PastSessionGroups.group(List.of(),
                List.of(roll("10:00"), roll("13:59"), fight("17:30"), roll("21:31")));

        assertThat(groups).hasSize(2);
        Group latest = groups.getFirst();
        assertThat(latest.start()).isEqualTo(at("21:31"));
        assertThat(latest.rolls()).isEqualTo(1);
        Group first = groups.get(1);
        assertThat(first.start()).isEqualTo(at("10:00"));
        assertThat(first.from()).isEqualTo(at("10:00"));
        assertThat(first.to()).isEqualTo(at("17:30").plusNanos(1000));
        assertThat(first.rolls()).isEqualTo(2);
        assertThat(first.fights()).isEqualTo(1);
        assertThat(first.planned()).isNull();
    }

    @Test
    void aPlannedSessionTakesWhatHappenedFromTwoHoursBeforeToTwoHoursAfter() {
        Planned evening = new Planned(at("19:00"), at("22:00"), "The crypt");

        List<Group> groups = PastSessionGroups.group(List.of(evening),
                List.of(roll("16:59"), roll("17:00"), fight("20:00"), roll("23:59"),
                        new Happened(at("23:59").plusSeconds(59), false),
                        new Happened(Instant.parse("2026-12-21T00:00:00Z"), false)));

        Group planned = groups.stream().filter(g -> g.planned() != null).findFirst().orElseThrow();
        assertThat(planned.start()).isEqualTo(at("19:00"));
        assertThat(planned.from()).isEqualTo(at("17:00"));
        assertThat(planned.to()).isEqualTo(Instant.parse("2026-12-21T00:00:00Z"));
        assertThat(planned.planned().note()).isEqualTo("The crypt");
        assertThat(planned.happened()).extracting(Happened::at)
                .containsExactly(at("17:00"), at("20:00"), at("23:59"), at("23:59").plusSeconds(59));
        assertThat(groups).hasSize(3);
        assertThat(groups.getFirst().happened()).extracting(Happened::at)
                .containsExactly(Instant.parse("2026-12-21T00:00:00Z"));
        Group before = groups.getLast();
        assertThat(before.planned()).isNull();
        assertThat(before.happened()).extracting(Happened::at).containsExactly(at("16:59"));
    }

    @Test
    void aPlannedSessionWithNothingRolledIsListedToo() {
        Planned held = new Planned(at("19:00"), at("22:00"), null);

        List<Group> groups = PastSessionGroups.group(List.of(held), List.of());

        assertThat(groups).singleElement().satisfies(g -> {
            assertThat(g.happened()).isEmpty();
            assertThat(g.start()).isEqualTo(at("19:00"));
        });
    }

    @Test
    void twoPlannedSessionsCloseTogetherShareTheTimeBetweenThemHalfEach() {
        Planned afternoon = new Planned(at("13:00"), at("15:00"), null);
        Planned evening = new Planned(at("18:00"), at("21:00"), null);

        List<Group> groups = PastSessionGroups.group(List.of(evening, afternoon),
                List.of(roll("16:29"), roll("16:30")));

        assertThat(groups).hasSize(2);
        assertThat(groups.getFirst().planned()).isEqualTo(evening);
        assertThat(groups.getFirst().from()).isEqualTo(at("16:30"));
        assertThat(groups.getFirst().happened()).extracting(Happened::at).containsExactly(at("16:30"));
        assertThat(groups.get(1).to()).isEqualTo(at("16:30"));
        assertThat(groups.get(1).happened()).extracting(Happened::at).containsExactly(at("16:29"));
    }

    @Test
    void plannedSessionsThatOverlapMeetAtTheSecondsStart() {
        Planned first = new Planned(at("13:00"), at("17:00"), null);
        Planned second = new Planned(at("16:00"), at("19:00"), null);

        List<Group> groups = PastSessionGroups.group(List.of(first, second), List.of(roll("15:59"), roll("16:00")));

        assertThat(groups.getFirst().planned()).isEqualTo(second);
        assertThat(groups.getFirst().happened()).extracting(Happened::at).containsExactly(at("16:00"));
        assertThat(groups.get(1).happened()).extracting(Happened::at).containsExactly(at("15:59"));
    }

    @Test
    void theLatestSessionComesFirst_plannedOrNot() {
        Planned yesterday = new Planned(DAY.minusSeconds(5 * 3600), DAY.minusSeconds(2 * 3600), null);

        List<Group> groups = PastSessionGroups.group(List.of(yesterday), List.of(roll("12:00"),
                new Happened(DAY.minusSeconds(30 * 3600), false)));

        assertThat(groups).extracting(Group::start)
                .containsExactly(at("12:00"), yesterday.start(), DAY.minusSeconds(30 * 3600));
    }
}
