package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;
import org.jspecify.annotations.Nullable;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;

/**
 * {@link UserSettings} as the JSON text of the account's {@code settings} column: none (null) while the user has chosen
 * nothing; settings that no longer read (none written so) as none, so that a user is never locked out by them. Tools
 * this version does not know (a later one's, after a rollback) are left out, and the other settings stay.
 */
@Converter
public class UserSettingsColumn implements AttributeConverter<UserSettings, String> {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    /** {@link UserSettings} as stored, with the tools by their names. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    private record Stored(@Nullable List<String> newCampaignTools, @Nullable Boolean outageMessages) {
    }

    @Override
    public @Nullable String convertToDatabaseColumn(@Nullable UserSettings settings) {
        return settings == null || settings.equals(UserSettings.NONE) ? null : JSON.writeValueAsString(settings);
    }

    @Override
    public UserSettings convertToEntityAttribute(@Nullable String json) {
        if (json == null) {
            return UserSettings.NONE;
        }
        try {
            Stored stored = JSON.readValue(json, Stored.class);
            return new UserSettings(BoardTool.named(stored.newCampaignTools()), stored.outageMessages());
        } catch (JacksonException e) {
            return UserSettings.NONE;
        }
    }
}
