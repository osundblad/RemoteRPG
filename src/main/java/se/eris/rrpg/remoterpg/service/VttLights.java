package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.MapObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The lights of a Universal VTT file as objects that shine: without a picture and see-through, so they show nothing
 * themselves. Read leniently: a range or brightness outside the limits is brought within them.
 */
final class VttLights {

    /** See-through: drawn as nothing. */
    static final String COLOR = "#ffffff00";
    private static final String NAME = "Light";
    private static final double SIZE = 0.5;
    private static final String WHITE = "#ffffff";
    /** {@code rrggbb}, with or without {@code aa} before it. */
    private static final Pattern HEX = Pattern.compile("#?(?:[0-9a-fA-F]{2})?([0-9a-fA-F]{6})");

    private VttLights() {
    }

    /** Whether the object is nothing but a light: it has no picture, and its color is see-through. */
    static boolean isOnlyLight(MapObject object) {
        return object.getLight() != null && object.getImageId() == null && object.getOverheadImageId() == null
                && object.getColor().length() == 9 && object.getColor().endsWith("00");
    }

    /** The file's lights on the map, stacked from {@code stackOrder}: those with a place on it. */
    static List<MapObject> objects(GameMap map, VttFile file, int stackOrder) {
        List<MapObject> objects = new ArrayList<>();
        for (VttFile.Lamp lamp : lamps(file)) {
            if (lamp == null || lamp.position() == null || lamp.position().x() == null || lamp.position().y() == null
                    || lamp.range() == null || !(lamp.range() > 0)) {
                continue;
            }
            double[] place = VttWalls.toBoard(file.resolution().origin(), lamp.position());
            if (place[0] < 0 || place[1] < 0 || place[0] > map.getWorldWidth() || place[1] > map.getWorldHeight()) {
                continue;
            }
            MapObject object = new MapObject(map.getSessionId(), map.getId(), NAME, null, place[0], place[1], SIZE, SIZE,
                    stackOrder++);
            object.setRound(true);
            object.setColor(COLOR);
            object.setLocked(true);
            object.setLight(BoardValidation.light(new Light(
                    Math.clamp(lamp.range(), BoardValidation.MIN_LIGHT_RANGE, BoardValidation.MAX_VISION_RADIUS),
                    color(lamp.color(), WHITE),
                    lamp.intensity() == null || lamp.intensity().isNaN() ? 1
                            : Math.clamp(lamp.intensity(), BoardValidation.MIN_LIGHT_INTENSITY, 1.0),
                    !Boolean.FALSE.equals(lamp.shadows()), true)));
            objects.add(object);
        }
        return objects;
    }

    static List<VttFile.Lamp> lamps(VttFile file) {
        return file.lights() == null ? List.of() : file.lights();
    }

    /** Sets the map's darkness, and how it looks, from the file: dark when it has lights and little other light. */
    static void setLight(GameMap map, VttFile file) {
        VttFile.Environment environment = file.environment();
        String ambient = environment == null ? null : color(environment.ambientLight(), null);
        map.setDark(ambient != null && !lamps(file).isEmpty() && brightness(ambient) < 0.5);
        if (ambient != null) {
            map.setAmbientLight(ambient);
        }
        map.setBakedLighting(environment != null && Boolean.TRUE.equals(environment.bakedLighting()));
    }

    /** {@code #rrggbb} from the file's color, which starts with its opacity; {@code missing} for none. */
    private static String color(String argb, String missing) {
        Matcher hex = HEX.matcher(argb == null ? "" : argb.strip());
        return hex.matches() ? "#" + hex.group(1).toLowerCase(Locale.ROOT) : missing;
    }

    /** From 0 (black) to 1 (white), as bright as it looks. */
    private static double brightness(String color) {
        int rgb = Integer.parseInt(color.substring(1), 16);
        return (0.299 * (rgb >> 16) + 0.587 * (rgb >> 8 & 0xff) + 0.114 * (rgb & 0xff)) / 255;
    }
}
