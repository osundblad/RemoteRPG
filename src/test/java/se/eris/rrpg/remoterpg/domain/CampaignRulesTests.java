package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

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

    @ParameterizedTest
    @CsvSource({"128, 128", "512, 512", "300, 256", "0, 256", ", 256"})
    void tokenPicturesAreMadeInOneOfThreeSizes_256WhenNotSaid(Integer given, int size) {
        assertThat(CampaignRules.DEFAULT.withTokenPictureSize(given).tokenPictureSize()).isEqualTo(size);
    }

    private static Resource resource(String name) {
        return new Resource(UUID.randomUUID(), name, 10, null, false, false, null, false, false);
    }
}
