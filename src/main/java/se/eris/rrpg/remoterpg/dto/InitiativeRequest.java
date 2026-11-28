package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.InitiativeRules;

/** The campaign's initiative rules, saved or as stored; null {@code initiative}: the campaign does not use it. */
public record InitiativeRequest(InitiativeRules initiative) {
}
