package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class CampaignRulesConverterTests {

    private final CampaignRulesConverter converter = new CampaignRulesConverter();

    @Test
    void optionsMissingFromTheStoredRulesGetTheirDefaults() {
        CampaignRules rules = converter.convertToEntityAttribute("{\"playersDraw\": false, \"futureOption\": 3}");
        assertThat(rules.playersDraw()).isFalse();
        assertThat(rules.playersMoveAnyPc()).isTrue();
        assertThat(rules.playersAddTokens()).isTrue();
        assertThat(rules.doorThickness()).isEqualTo(CampaignRules.DEFAULT_DOOR_THICKNESS);
        assertThat(rules.hitPointsEnabled()).isFalse();
        assertThat(rules.totalHpUsed()).isTrue();
        assertThat(rules.hitLocationsUsed()).isTrue();
        assertThat(rules.locationsReduceTotal()).isFalse();
        assertThat(rules.armorEnabled()).isFalse();
        assertThat(rules.trackExperience()).isFalse();
        assertThat(rules.statModifierStyle()).isEqualTo(StatModifierStyle.CHEVRON);
        assertThat(rules.derivedValues()).isEmpty();
        assertThat(rules.tokenSnap()).isEqualTo(TokenSnap.FREE);
        assertThat(converter.convertToEntityAttribute(null)).isEqualTo(CampaignRules.DEFAULT);
    }

    @Test
    void anAttributeSavedBeforeTheyHadATypeIsText() {
        CampaignRules rules = converter.convertToEntityAttribute(
                "{\"fields\":[{\"key\":\"ras\",\"label\":\"Ras\",\"choices\":[\"Alv\"]}]}");
        assertThat(rules.fields()).containsExactly(
                new SheetField("ras", "Ras", java.util.List.of("Alv"), SheetField.Type.TEXT));
        CampaignRules numbers = CampaignRules.DEFAULT.withFields(java.util.List.of(
                new SheetField("syn", null, null, SheetField.Type.NUMBER)));
        assertThat(converter.convertToEntityAttribute(converter.convertToDatabaseColumn(numbers))).isEqualTo(numbers);
    }

    @Test
    void rulesAreKeptWithEveryOption() {
        CampaignRules rules = CampaignRules.DEFAULT.withTrackExperience(true).withDoorThickness(24)
                .withStatModifierStyle(StatModifierStyle.DELTA).withTokenSnap(TokenSnap.HALF)
                .withDerivedValues(java.util.List.of(new DerivedValue("Skadebonus", "weapons", "$STY + $STO > 25 ? '+T6' : ''")));
        assertThat(converter.convertToEntityAttribute(converter.convertToDatabaseColumn(rules))).isEqualTo(rules);
        assertThat(converter.convertToDatabaseColumn(CampaignRules.DEFAULT)).contains("\"hitLocationsUsed\":true");
    }
}
