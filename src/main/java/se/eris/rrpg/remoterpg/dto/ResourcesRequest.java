package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.Resource;
import se.eris.rrpg.remoterpg.domain.Rest;

import java.util.List;

/** The campaign's resources and rests as the GM saves them, in order; new resources have no id yet. */
public record ResourcesRequest(List<Resource> resources, List<Rest> rests) {
}
