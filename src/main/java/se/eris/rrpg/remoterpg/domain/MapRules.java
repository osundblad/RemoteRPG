package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import org.jspecify.annotations.NonNull;

/**
 * The GM's options for a map, kept as JSON on it (as {@link CampaignRules} are on the campaign), so a new option needs
 * no new column. An option that is missing (null, e.g. one added after the map was saved) gets its default here, so
 * none is ever null; a placement area that is missing is the default one, worked out from the board's size.
 *
 * <p>What is not an option stays a column of the map: its id and campaign (the database's keys and index), its name,
 * picture, size and origin, whether the players know it, its tab order, when it was made, its turn and its fight.
 *
 * @param showGrid            the grid is drawn over the picture (default true)
 * @param imageScale          the picture's scale (default 1)
 * @param imageOffsetX        how far the picture is moved right, in board pixels (default 0)
 * @param imageOffsetY        how far the picture is moved down, in board pixels (default 0)
 * @param gridOpacity         how strongly the grid shows, 0.05 to 1 (default 0.5)
 * @param gridColor           the color of the grid lines, #rrggbb (default white)
 * @param backgroundColor     the color of the board where the picture does not cover it, #rrggbb (default
 *                            {@link GameMap#DEFAULT_BACKGROUND_COLOR})
 * @param fogEnabled          fog of war is on (default false)
 * @param autoRecalculateFog  the fog is worked out again by itself as things move (default false)
 * @param defaultVisionRadius how far the PCs see without a vision of their own, in squares (default
 *                            {@link GameMap#DEFAULT_VISION_RADIUS})
 * @param turnsEnabled        turns are counted (default false)
 * @param statesEnabled       PCs/NPCs have states (default false)
 * @param stateTurnsGmOnly    the turns left on the states are the GM's to know (default true)
 * @param pcArea              where new PCs go; null for the default area
 * @param npcArea             where new NPCs go; null for the default area
 * @param objectArea          where new objects go; null for the default area
 * @param dark                the map is dark: the PCs see only what is lit, or within their dark sight (default false)
 * @param ambientLight        what a dark map looks like where nothing lights it, #rrggbb (default
 *                            {@link GameMap#DEFAULT_AMBIENT_LIGHT})
 * @param ambientSight        how bright the ambient light must be, in percent, for the PCs to see some way without
 *                            lights (default {@link GameMap#DEFAULT_AMBIENT_SIGHT})
 * @param bakedLighting       the picture has its light painted in (default false)
 * @param hatching            the rock outside the walls is drawn with Dyson hatching (default false)
 * @param hatchingColor       the color the hatching is drawn in, #rrggbb; null for the walls' colors
 * @param scale               how long a square is on this map; null for the campaign's ({@link Distances#square()})
 * @param tokenSnap           where tokens may be put down on this map; null for the campaign's
 *                            ({@link CampaignRules#tokenSnap()}, from before each map had its own)
 * @param highestAbove        how far above the ground the PCs and NPCs may go, in squares (default 0)
 * @param deepestBelow        how far below the ground they may go, in squares (default 0)
 * @param gridShape           whether the grid is squares or hexes (default {@link GridShape#SQUARES})
 * @param wallsStopTokens     walls stop the tokens the players drag across them (default false, as for the maps
 *                            from before the option; a new map has it on, see {@link GameMap})
 * @param wallsRouteTokens    where walls stop the players' tokens, a token dragged past one goes round the walls the
 *                            player knows of by the shortest way (default true)
 * @param exploreAlongWay     while the fog is worked out by itself, what a PC sees on its way to where it is moved is
 *                            explored too (default true)
 * @param kind                what the map is for (default {@link MapKind#BOARD})
 * @param travel              what the GM has chosen for a travel map (default {@link TravelRules#DEFAULT}); means
 *                            nothing on another
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record MapRules(Boolean showGrid, Double imageScale, Integer imageOffsetX, Integer imageOffsetY,
                       Double gridOpacity, String gridColor, String backgroundColor, Boolean fogEnabled,
                       Boolean autoRecalculateFog, Integer defaultVisionRadius, Boolean turnsEnabled,
                       Boolean statesEnabled, Boolean stateTurnsGmOnly, PlacementArea pcArea,
                       PlacementArea npcArea, PlacementArea objectArea, Boolean dark, String ambientLight,
                       Integer ambientSight, Boolean bakedLighting, Boolean hatching, String hatchingColor,
                       SquareScale scale, TokenSnap tokenSnap, Integer highestAbove, Integer deepestBelow,
                       GridShape gridShape, Boolean wallsStopTokens, Boolean wallsRouteTokens,
                       Boolean exploreAlongWay, MapKind kind, TravelRules travel) {

    /** A map's options before the GM changed any. */
    public static final MapRules DEFAULT = new MapRules(null, null, null, null, null, null, null, null, null, null,
            null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null,
            null, null, null, null);

    public MapRules {
        showGrid = showGrid == null || showGrid;
        imageScale = imageScale == null ? 1.0 : imageScale;
        imageOffsetX = imageOffsetX == null ? 0 : imageOffsetX;
        imageOffsetY = imageOffsetY == null ? 0 : imageOffsetY;
        gridOpacity = gridOpacity == null ? 0.5 : gridOpacity;
        gridColor = gridColor == null ? "#ffffff" : gridColor;
        backgroundColor = backgroundColor == null ? GameMap.DEFAULT_BACKGROUND_COLOR : backgroundColor;
        fogEnabled = fogEnabled != null && fogEnabled;
        autoRecalculateFog = autoRecalculateFog != null && autoRecalculateFog;
        defaultVisionRadius = defaultVisionRadius == null ? GameMap.DEFAULT_VISION_RADIUS : defaultVisionRadius;
        turnsEnabled = turnsEnabled != null && turnsEnabled;
        statesEnabled = statesEnabled != null && statesEnabled;
        stateTurnsGmOnly = stateTurnsGmOnly == null || stateTurnsGmOnly;
        dark = dark != null && dark;
        ambientLight = ambientLight == null ? GameMap.DEFAULT_AMBIENT_LIGHT : ambientLight;
        ambientSight = ambientSight == null ? GameMap.DEFAULT_AMBIENT_SIGHT : ambientSight;
        bakedLighting = bakedLighting != null && bakedLighting;
        hatching = hatching != null && hatching;
        highestAbove = highestAbove == null ? 0 : highestAbove;
        deepestBelow = deepestBelow == null ? 0 : deepestBelow;
        gridShape = gridShape == null ? GridShape.SQUARES : gridShape;
        wallsStopTokens = wallsStopTokens != null && wallsStopTokens;
        wallsRouteTokens = wallsRouteTokens == null || wallsRouteTokens;
        exploreAlongWay = exploreAlongWay == null || exploreAlongWay;
        kind = kind == null ? MapKind.BOARD : kind;
        travel = travel == null ? TravelRules.DEFAULT : travel;
    }

    /** The options of the map as it is now. */
    public static @NonNull MapRules of(GameMap m) {
        return new MapRules(m.isShowGrid(), m.getImageScale(), m.getImageOffsetX(), m.getImageOffsetY(),
                m.getGridOpacity(), m.getGridColor(), m.getBackgroundColor(), m.isFogEnabled(),
                m.isAutoRecalculateFog(), m.getDefaultVisionRadius(), m.isTurnsEnabled(), m.isStatesEnabled(),
                m.isStateTurnsGmOnly(), m.getPcArea(), m.getNpcArea(), m.getObjectArea(), m.isDark(),
                m.getAmbientLight(), m.getAmbientSight(), m.isBakedLighting(), m.isHatching(), m.getHatchingColor(),
                m.getScale(), m.getTokenSnap(), m.getHighestAbove(), m.getDeepestBelow(), m.getGridShape(),
                m.isWallsStopTokens(), m.isWallsRouteTokens(), m.isExploreAlongWay(), m.getKind(),
                m.getTravelRules());
    }

    /**
     * These options but for whether turns are counted, which play changes too (the first fight on a map has it count
     * them): the same for two that differ only in that.
     */
    public @NonNull MapRules withoutTurns() {
        return new MapRules(showGrid, imageScale, imageOffsetX, imageOffsetY, gridOpacity, gridColor, backgroundColor,
                fogEnabled, autoRecalculateFog, defaultVisionRadius, null, statesEnabled, stateTurnsGmOnly, pcArea,
                npcArea, objectArea, dark, ambientLight, ambientSight, bakedLighting, hatching, hatchingColor, scale,
                tokenSnap, highestAbove, deepestBelow, gridShape, wallsStopTokens, wallsRouteTokens, exploreAlongWay,
                kind, travel);
    }

    /** Gives the map these options. */
    public void applyTo(GameMap m) {
        m.setShowGrid(showGrid);
        m.setImageScale(imageScale);
        m.setImageOffsetX(imageOffsetX);
        m.setImageOffsetY(imageOffsetY);
        m.setGridOpacity(gridOpacity);
        m.setGridColor(gridColor);
        m.setBackgroundColor(backgroundColor);
        m.setFogEnabled(fogEnabled);
        m.setAutoRecalculateFog(autoRecalculateFog);
        m.setDefaultVisionRadius(defaultVisionRadius);
        m.setTurnsEnabled(turnsEnabled);
        m.setStatesEnabled(statesEnabled);
        m.setStateTurnsGmOnly(stateTurnsGmOnly);
        m.setPcArea(pcArea);
        m.setNpcArea(npcArea);
        m.setObjectArea(objectArea);
        m.setDark(dark);
        m.setAmbientLight(ambientLight);
        m.setAmbientSight(ambientSight);
        m.setBakedLighting(bakedLighting);
        m.setHatching(hatching);
        m.setHatchingColor(hatchingColor);
        m.setScale(scale);
        m.setTokenSnap(tokenSnap);
        m.setHighestAbove(highestAbove);
        m.setDeepestBelow(deepestBelow);
        m.setGridShape(gridShape);
        m.setWallsStopTokens(wallsStopTokens);
        m.setWallsRouteTokens(wallsRouteTokens);
        m.setExploreAlongWay(exploreAlongWay);
        m.setKind(kind);
        m.setTravelRules(travel);
    }
}
