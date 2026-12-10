package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.TestRules;

/** The campaign's test rules, saved or as stored; null {@code tests} saves the defaults. */
public record TestsRequest(TestRules tests) {
}
