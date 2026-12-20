package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;
import org.jspecify.annotations.Nullable;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

/**
 * {@link UserSettings} as the JSON text of the account's {@code settings} column: none (null) while the user has chosen
 * nothing; settings that no longer read (none written so) as none, so that a user is never locked out by them.
 */
@Converter
public class UserSettingsColumn implements AttributeConverter<UserSettings, String> {

    private static final JsonMapper JSON = JsonMapper.builder().build();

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
            return JSON.readValue(json, UserSettings.class);
        } catch (JacksonException e) {
            return UserSettings.NONE;
        }
    }
}
