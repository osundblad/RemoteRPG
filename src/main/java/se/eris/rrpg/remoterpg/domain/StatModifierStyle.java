package se.eris.rrpg.remoterpg.domain;

/** How a sheet shows a stat with a temporary modifier, e.g. 16 lowered to 12. */
public enum StatModifierStyle {
    /** The modified value, then the change: "12 (-4)". */
    DELTA,
    /** The value struck through, then the modified one: "16 12". */
    STRUCK,
    /** The value, a chevron down (or up), then the modified one: "16 ▼ 12". */
    CHEVRON
}
