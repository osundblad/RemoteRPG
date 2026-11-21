package se.eris.rrpg.remoterpg.dto;

/** A campaign's sheet layout, saved or as stored; {@code layout} null is the default layout. */
public record SheetLayoutRequest(SheetLayoutNode layout) {
}
