package se.eris.rrpg.remoterpg.service;

import java.util.List;

/** The campaigns with these names have no owner now, as a user who deleted their own account left them to the group. */
public record CampaignsLeft(List<String> names) {
}
