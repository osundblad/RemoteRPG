package se.eris.rrpg.remoterpg.domain;

/**
 * How thick a wall is drawn, centered on its line: only the look, as it blocks sight along the line whatever its
 * thickness. {@link #THIN} is 5 pixels, as every wall was before walls had a thickness; {@link #MEDIUM} and
 * {@link #THICK} are as wide as the campaign sets them (see {@link CampaignRules}).
 */
public enum WallThickness {
    THIN,
    MEDIUM,
    THICK
}
