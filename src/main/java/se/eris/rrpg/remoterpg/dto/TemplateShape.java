package se.eris.rrpg.remoterpg.dto;

/**
 * The shape of an area template: a line of fire (a thin line from a shooter to a target, catching what it touches), a
 * circle, a cone, a square, or a line area a square wide.
 */
public enum TemplateShape {
    LINE_OF_FIRE,
    CIRCLE,
    CONE,
    SQUARE,
    LINE
}
