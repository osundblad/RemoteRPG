package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import org.jspecify.annotations.NonNull;

/**
 * A skill's value; {@code experience} collected in it, from 0 up; and {@code heldExperience}, from 0 up, which the
 * GM has given in it and not granted yet: only the GM sees it. A missing number is 0.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record SkillValue(String name, Integer value, Integer experience, Integer heldExperience) {

    public SkillValue {
        value = value == null ? 0 : value;
        experience = experience == null ? 0 : experience;
        heldExperience = heldExperience == null ? 0 : heldExperience;
    }

    public @NonNull SkillValue withName(String name) {
        return new SkillValue(name, value, experience, heldExperience);
    }

    public @NonNull SkillValue withExperience(int experience) {
        return new SkillValue(name, value, experience, heldExperience);
    }

    public @NonNull SkillValue withHeldExperience(int heldExperience) {
        return new SkillValue(name, value, experience, heldExperience);
    }
}
