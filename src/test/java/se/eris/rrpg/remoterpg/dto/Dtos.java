package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.GearEffects.ArmorChange;
import se.eris.rrpg.remoterpg.domain.GearEffects.SkillChange;
import se.eris.rrpg.remoterpg.domain.GearEffects.StatChange;
import se.eris.rrpg.remoterpg.domain.HitRoll;
import se.eris.rrpg.remoterpg.domain.RollRange;
import se.eris.rrpg.remoterpg.domain.StatModifierStyle;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.domain.WallKind;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * The commands, requests and values the clients send, as the tests make them: without the parts a test leaves out,
 * which are null (or the default the record gives for null), as when a client leaves them out of its message.
 */
public final class Dtos {

    private Dtos() {
    }

    public static AddStrokeCommand addStroke(String color, double width, List<Double> points) {
        return new AddStrokeCommand(color, width, points, null, null);
    }

    public static AddStrokeCommand addStroke(String color, double width, List<Double> points,
                                                    Boolean asPlayer) {
        return new AddStrokeCommand(color, width, points, asPlayer, null);
    }

    public static AddTokenCommand addToken(TokenType type, String label, String description, double x,
                                                  double y, String color, UUID ownerParticipantId, UUID imageId) {
        return new AddTokenCommand(type, label, description, x, y, color, ownerParticipantId, imageId, null, null);
    }

    public static AddWallCommand addWall(double x1, double y1, double x2, double y2, WallKind kind) {
        return new AddWallCommand(x1, y1, x2, y2, kind, null, null);
    }

    public static AddWallCommand addWall(double x1, double y1, double x2, double y2, WallKind kind,
                                                String color) {
        return new AddWallCommand(x1, y1, x2, y2, kind, color, null);
    }

    public static AddWallsCommand.WallSegment wallSegment(double x1, double y1, double x2, double y2) {
        return new AddWallsCommand.WallSegment(x1, y1, x2, y2, null);
    }

    public static CampaignArchive.GearEntry archiveGearEntry(String name, Boolean on, Integer ap,
                                                             Map<Integer, Integer> locationAp, List<Integer> locations,
                                                             Map<String, Integer> stats,
                                                             Map<String, Integer> skills) {
        return new CampaignArchive.GearEntry(name, on, ap, locationAp, locations, stats, skills, null, null, null,
                null);
    }

    public static CampaignArchive.LocationHpEntry archiveLocationHpEntry(String name, int max, int current,
                                                                         Integer number) {
        return new CampaignArchive.LocationHpEntry(name, max, current, number, null, null);
    }

    public static CampaignStateDto campaignState(UUID id, String name, String icon, boolean hasDuration) {
        return new CampaignStateDto(id, name, icon, hasDuration, true);
    }

    public static CharacterSheetDto.StatValue sheetStatValue(UUID statId, int value) {
        return new CharacterSheetDto.StatValue(statId, value, 0);
    }

    public static CharacterSheetDto.Skill sheetSkill(String name, int value, int experience) {
        return new CharacterSheetDto.Skill(name, value, experience, null);
    }

    public static CopyTokensCommand copyTokens(List<UUID> tokenIds, double x, double y) {
        return new CopyTokensCommand(tokenIds, x, y, null);
    }

    public static EraseAlongCommand eraseAlong(List<Double> path, double radius) {
        return new EraseAlongCommand(path, radius, null, null);
    }

    public static EraseAlongCommand eraseAlong(List<Double> path, double radius, UUID undoId) {
        return new EraseAlongCommand(path, radius, null, undoId);
    }

    public static EraseStrokeCommand eraseStroke(UUID strokeId) {
        return new EraseStrokeCommand(strokeId, null);
    }

    public static EraseWallPartsCommand eraseWallParts(List<EraseWallPartsCommand.Part> parts) {
        return new EraseWallPartsCommand(parts, null);
    }

    public static EraseWallPieceCommand eraseWallPiece(UUID wallId, double x, double y) {
        return new EraseWallPieceCommand(wallId, x, y, null);
    }

    public static GearDto gear(UUID id, String name, Boolean active, List<ArmorChange> armor,
                                  List<StatChange> stats, List<SkillChange> skills, Boolean weapon, String damage,
                                  Integer durability, Integer durabilityMax) {
        return new GearDto(id, name, active, armor, stats, skills, weapon, damage, durability, durabilityMax, null);
    }

    public static GeneratorRollRequest generatorRoll(String table, Integer times, List<String> parameters) {
        return new GeneratorRollRequest(table, times, parameters, null);
    }

    /** The die of the table's first hit roll (its only one, in most tests). */
    public static int die(HitLocationTableDto table) {
        return table.rolls().getFirst().die();
    }

    /** The location's range of its table's first hit roll, as "from-to". */
    public static String range(HitLocationDto location) {
        RollRange range = location.rolls().getFirst();
        return range.from() + "-" + range.to();
    }

    public static HitLocationDto hitLocation(UUID id, String name, int rollFrom, int rollTo) {
        return new HitLocationDto(id, name, RollRange.only(rollFrom, rollTo), null, null);
    }

    /** The first table of the settings, which sheets without a table of their own use; null when there is none. */
    public static HitLocationTableDto defaultTable(HitPointsDto hitPoints) {
        List<HitLocationTableDto> tables = hitPoints.tables();
        return tables == null || tables.isEmpty() ? null : tables.getFirst();
    }

    /** Settings that roll hit locations in the dice log. */
    public static HitPointsDto hitPoints(boolean enabled, boolean totalHpUsed, boolean hitLocationsUsed,
                                            List<HitLocationTableDto> tables, Boolean locationsReduceTotal,
                                            Boolean armorEnabled) {
        return new HitPointsDto(enabled, totalHpUsed, hitLocationsUsed, tables, locationsReduceTotal, armorEnabled,
                null);
    }

    /** Settings with a single table, called {@value HitPointsDto#DEFAULT_TABLE}. */
    public static HitPointsDto hitPoints(boolean enabled, boolean totalHpUsed, boolean hitLocationsUsed, int die,
                                            List<HitLocationDto> locations, Boolean locationsReduceTotal,
                                            HitLocationDto.Box totalBox, Boolean armorEnabled) {
        return hitPoints(enabled, totalHpUsed, hitLocationsUsed,
                List.of(new HitLocationTableDto(null, HitPointsDto.DEFAULT_TABLE, HitRoll.only(die), locations,
                        totalBox)),
                locationsReduceTotal, armorEnabled);
    }

    public static HitPointsDto hitPoints(boolean enabled, boolean totalHpUsed, boolean hitLocationsUsed, int die,
                                            List<HitLocationDto> locations, Boolean locationsReduceTotal,
                                            HitLocationDto.Box totalBox) {
        return hitPoints(enabled, totalHpUsed, hitLocationsUsed, die, locations, locationsReduceTotal, totalBox,
                false);
    }

    public static HitPointsDto hitPoints(boolean enabled, boolean totalHpUsed, boolean hitLocationsUsed, int die,
                                            List<HitLocationDto> locations, Boolean locationsReduceTotal) {
        return hitPoints(enabled, totalHpUsed, hitLocationsUsed, die, locations, locationsReduceTotal, null);
    }

    public static HitPointsDto hitPoints(boolean enabled, boolean totalHpUsed, boolean hitLocationsUsed, int die,
                                            List<HitLocationDto> locations) {
        return hitPoints(enabled, totalHpUsed, hitLocationsUsed, die, locations, false, null);
    }

    public static LightSettings lightSettings(boolean dark, String ambientLight, boolean bakedLighting) {
        return new LightSettings(dark, ambientLight, bakedLighting, null);
    }

    /** Moves the token without turning it. */
    public static MoveTokenCommand moveToken(UUID tokenId, double x, double y, boolean done) {
        return new MoveTokenCommand(tokenId, x, y, null, done);
    }

    public static RemoveNoteCommand removeNote(UUID noteId) {
        return new RemoveNoteCommand(noteId, null);
    }

    public static RemoveObjectCommand removeObject(UUID objectId) {
        return new RemoveObjectCommand(objectId, null);
    }

    public static RemoveTokenCommand removeToken(UUID tokenId) {
        return new RemoveTokenCommand(tokenId, null);
    }

    /** Every rule, as a complete change: the default door look, and the walls as thick as they are. */
    public static SettingsChange settings(boolean playersMoveAnyPc, boolean playersAddTokens, boolean playersDraw) {
        return new SettingsChange(playersMoveAnyPc, playersAddTokens, playersDraw,
                SessionSettings.DEFAULT_DOOR_THICKNESS);
    }

    public static SetExperienceRequest setExperience(String skill, int experience) {
        return new SetExperienceRequest(skill, experience, null);
    }

    public static SetVisionCommand setVision(UUID tokenId, int visionRadius) {
        return new SetVisionCommand(tokenId, visionRadius, null);
    }

    public static SheetGearRequest sheetGear(UUID fromLibrary, UUID gearId, Boolean active, List<GearDto> add) {
        return new SheetGearRequest(fromLibrary, gearId, active, add, null);
    }

    public static SheetGearRequest sheetGear(UUID fromLibrary, UUID gearId, Boolean active) {
        return new SheetGearRequest(fromLibrary, gearId, active, null, null);
    }

    public static SheetInput sheetInput(Map<String, Integer> stats, Map<String, Integer> skills, SheetInput.Hp hp,
                                        Map<String, Integer> experience, Map<String, Integer> heldExperience,
                                        List<SheetInput.Gear> gear, List<SheetInput.Gear> weapons,
                                        String description) {
        return new SheetInput(stats, skills, hp, experience, heldExperience, gear, weapons, description, null);
    }

    public static SheetInput sheetInput(Map<String, Integer> stats, Map<String, Integer> skills, SheetInput.Hp hp,
                                        Map<String, Integer> experience, Map<String, Integer> heldExperience,
                                        List<SheetInput.Gear> gear, String description) {
        return sheetInput(stats, skills, hp, experience, heldExperience, gear, null, description);
    }

    public static SheetInput sheetInput(Map<String, Integer> stats, Map<String, Integer> skills, SheetInput.Hp hp,
                                        Map<String, Integer> experience, Map<String, Integer> heldExperience,
                                        List<SheetInput.Gear> gear) {
        return sheetInput(stats, skills, hp, experience, heldExperience, gear, null, null);
    }

    public static SheetInput sheetInput(Map<String, Integer> stats, Map<String, Integer> skills, SheetInput.Hp hp) {
        return sheetInput(stats, skills, hp, null, null, null);
    }

    public static SheetInput sheetInput(Map<String, Integer> stats, Map<String, Integer> skills, SheetInput.Hp hp,
                                        Map<String, Integer> experience) {
        return sheetInput(stats, skills, hp, experience, null, null);
    }

    public static SheetInput sheetInput(Map<String, Integer> stats, Map<String, Integer> skills, SheetInput.Hp hp,
                                        Map<String, Integer> experience, Map<String, Integer> heldExperience) {
        return sheetInput(stats, skills, hp, experience, heldExperience, null);
    }

    public static SheetInput.Hp sheetInputHp(Integer total, Map<String, Integer> locations, Integer ap,
                                             Map<String, Integer> locationAp) {
        return new SheetInput.Hp(total, locations, ap, locationAp, null);
    }

    public static SheetInput.Gear sheetInputGear(String name, Boolean on, Integer ap, Map<Integer, Integer> locationAp,
                                                 Map<String, Integer> stats, Map<String, Integer> skills,
                                                 String damage, Integer durability, Integer durabilityCurrent) {
        return new SheetInput.Gear(name, on, ap, locationAp, stats, skills, damage, durability, durabilityCurrent,
                null);
    }

    public static SheetInput.Gear sheetInputGear(String name, Boolean on, Integer ap, Map<Integer, Integer> locationAp,
                                                 Map<String, Integer> stats, Map<String, Integer> skills) {
        return new SheetInput.Gear(name, on, ap, locationAp, stats, skills, null, null, null, null);
    }

    public static UpdateCampaignSkillsRequest updateCampaignSkills(List<CampaignSkillDto> skills) {
        return new UpdateCampaignSkillsRequest(skills, null);
    }

    /** Leaving the attributes as they are. */
    public static UpdateCampaignStatsRequest updateCampaignStats(List<CampaignStatDto> stats,
                                                                        StatModifierStyle statModifierStyle,
                                                                        List<DerivedValue> derivedValues,
                                                                        List<UUID> tablesProjectIds) {
        return new UpdateCampaignStatsRequest(stats, statModifierStyle, derivedValues, tablesProjectIds, null);
    }

    /** Without light. */
    public static UpdateObjectCommand updateObject(UUID objectId, String name, UUID imageId, double width,
                                                          double height, boolean playersCanMove, boolean revealed,
                                                          boolean blocksVision, boolean round, String color,
                                                          String description, Integer visionLimit, Double opacity,
                                                          UUID overheadImageId, Boolean locked) {
        return new UpdateObjectCommand(objectId, name, imageId, width, height, playersCanMove, revealed, blocksVision,
                round, color, description, visionLimit, opacity, overheadImageId, locked, null);
    }

    /** A change of status or admin flag only. */
    public static UpdateUserRequest updateUser(UserStatus status, Boolean admin) {
        return new UpdateUserRequest(status, admin, null, null);
    }

    /** A change of status chosen on a list that showed the user with {@code shown}. */
    public static UpdateUserRequest changeStatus(UserStatus shown, UserStatus status) {
        return new UpdateUserRequest(status, null, null, shown);
    }
}
