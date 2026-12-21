package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * GM only: places an object on the map, centered at {@code (x, y)}, {@code width} by {@code height} squares. A
 * {@code round} object is a disc {@code width} squares across; {@code height} is then ignored. Without an
 * {@code imageId} it is drawn as a plain shape in {@code color} ({@code #rrggbb}, gray when null). The
 * {@code description} is Markdown and may be null.
 */
public record AddObjectCommand(String name, UUID imageId, double x, double y, double width, double height,
                               boolean round, String color, String description) {
}
