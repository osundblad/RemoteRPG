package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * Why a request to the API was refused, and the {@code field} of the request that is at fault, so it can be told
 * there; without one when it is about no field in particular.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ApiErrorDto(int status, String message, String field) {
}
