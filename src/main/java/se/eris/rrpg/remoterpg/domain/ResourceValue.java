package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * How much of a campaign's {@link Resource} a sheet has.
 *
 * @param current how much it has now, or null while it has what it starts with (see {@link Resource#restEmpties()})
 * @param max     the character's own maximum, for a resource where each character has one ({@link Resource#ownMax()});
 *                null otherwise, and for a character without the resource
 */
@JsonIgnoreProperties(ignoreUnknown = true)
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ResourceValue(Integer current, Integer max) {
}
