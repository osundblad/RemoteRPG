package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** What the campaign's rules give for its fights and its resources. */
class CampaignRulesTests {

    @Test
    void itsFightsGoOnByItsInitiativeRules_orTheDefaultsWhileItUsesNone() {
        InitiativeRules rules = InitiativeRules.DEFAULT.withFormula("1d20");

        assertThat(CampaignRules.DEFAULT.initiativeOrDefault()).isSameAs(InitiativeRules.DEFAULT);
        assertThat(CampaignRules.DEFAULT.withInitiative(rules).initiativeOrDefault()).isSameAs(rules);
    }

    @Test
    void aResourceIsFoundByItsId_orByItsNameInAnyCase() {
        Resource mana = resource("Mana");
        Resource bennies = resource("Bennies");
        CampaignRules rules = CampaignRules.DEFAULT.withResources(List.of(mana, bennies));

        assertThat(rules.resource(bennies.id())).containsSame(bennies);
        assertThat(rules.resource(UUID.randomUUID())).isEmpty();
        assertThat(rules.resourceNamed(" mANA ")).containsSame(mana);
        assertThat(rules.resourceNamed("Ammo")).isEmpty();
    }

    private static Resource resource(String name) {
        return new Resource(UUID.randomUUID(), name, 10, null, false, false, null, false, false);
    }
}
