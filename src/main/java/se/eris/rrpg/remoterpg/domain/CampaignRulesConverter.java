package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;
import tools.jackson.databind.json.JsonMapper;

/** Keeps {@link CampaignRules} in a text column as JSON; missing options get their defaults. */
@Converter
public class CampaignRulesConverter implements AttributeConverter<CampaignRules, String> {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Override
    public String convertToDatabaseColumn(CampaignRules rules) {
        return JSON.writeValueAsString(rules == null ? CampaignRules.DEFAULT : rules);
    }

    @Override
    public CampaignRules convertToEntityAttribute(String text) {
        return text == null || text.isBlank() ? CampaignRules.DEFAULT : JSON.readValue(text, CampaignRules.class);
    }
}
