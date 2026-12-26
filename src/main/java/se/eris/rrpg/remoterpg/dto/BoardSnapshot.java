package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.Resource;
import se.eris.rrpg.remoterpg.domain.Rest;
import se.eris.rrpg.remoterpg.domain.SheetField;
import se.eris.rrpg.remoterpg.domain.StatModifierStyle;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Full board state used when joining or reconnecting. The GM gets every map; players only the revealed ones.
 * {@code joinCode} is only set for the GM. {@code states} is the campaign's list of PC/NPC states,
 * {@code hitPoints} its hit point settings, {@code stats} and {@code skills} what character sheets list,
 * {@code trackExperience} whether PCs/NPCs collect experience in their skills, and {@code statModifierStyle} how
 * sheets show stats with a temporary modifier. {@code gear} is the campaign's library of gear to copy onto sheets.
 * {@code derivedValues} are what every sheet shows worked out from its stats, {@code tablesProjectIds} the generator
 * projects whose tables they may roll on, the one highest up first. {@code rolls} are the campaign's recent rolls
 * the viewer may see, oldest first. {@code sheetLayout} is how the campaign's sheets are laid out, null for the
 * default layout, and {@code sheetPanelLayout} how the Sheet panel shows them, null for as the full sheet.
 * {@code fields} are the campaign's attributes, such as a race, which each sheet can have a value for.
 * {@code handouts} are the campaign's handouts the viewer may read: all of them for the GM, without the GM text for
 * players, in the order they were made. {@code resources} are what the sheets spend and get back, and {@code rests}
 * the rests that bring them back, in order. {@code signals} are who said they are away and whose hands are up, and
 * {@code safetyCards} the safety cards open: every one no GM got yet for a GM, those played a moment ago for players.
 * {@code clocks} are the campaign's clocks the viewer may see: all of them for the GM, the shown ones for players, in
 * the order they were made. {@code unsavedSince} is, for a GM, since when nothing done in the campaign has been saved,
 * once that has been so for a while; null otherwise. {@code offer} is the campaign offered to a GM, for its owner and
 * that GM only; null for everybody else, and while it is offered to nobody.
 */
public record BoardSnapshot(UUID sessionId, String sessionName, String joinCode, SessionSettings settings,
                            List<MapBoardDto> maps, List<ParticipantDto> participants,
                            List<CampaignStateDto> states, HitPointsDto hitPoints,
                            List<CampaignStatDto> stats, List<CampaignSkillDto> skills,
                            boolean trackExperience, StatModifierStyle statModifierStyle, List<GearDto> gear,
                            List<DerivedValue> derivedValues, List<UUID> tablesProjectIds, List<RollDto> rolls,
                            SheetLayoutNode sheetLayout, SheetLayoutNode sheetPanelLayout, List<SheetField> fields,
                            List<HandoutDto> handouts, List<Resource> resources, List<Rest> rests,
                            TableSignalsDto signals, List<SafetyCardDto> safetyCards, List<ClockDto> clocks,
                            Instant unsavedSince, OwnerOffer offer) {
}
