package se.eris.rrpg.remoterpg.dto;

/**
 * A campaign's sheet layouts, saved or as stored: the full sheet's ({@code layout}, null: the default layout) and the
 * Sheet panel's ({@code panelLayout}, null: it shows the full sheet's).
 */
public record SheetLayoutRequest(SheetLayoutNode layout, SheetLayoutNode panelLayout) {
}
