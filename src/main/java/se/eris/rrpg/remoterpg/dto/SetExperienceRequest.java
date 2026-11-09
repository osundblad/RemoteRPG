package se.eris.rrpg.remoterpg.dto;

/**
 * Changes the experience a character has collected in one of its skills, by the skill's name: sets it to
 * {@code experience}, or adds {@code add} (negative to take some away). Exactly one of them is given. What the GM gives
 * is held until granted.
 */
public record SetExperienceRequest(String skill, Integer experience, Integer add) {

    public SetExperienceRequest(String skill, int experience) {
        this(skill, experience, null);
    }
}
