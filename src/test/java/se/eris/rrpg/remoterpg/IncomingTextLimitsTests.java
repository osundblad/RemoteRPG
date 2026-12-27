package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * No text a client sends is taken at any length: each one in a body ({@link IncomingTexts}) says its most characters
 * with {@code @Size}, or is listed here under what keeps it short. A new text fails until it has either; the check
 * named for it is tested where it is.
 */
class IncomingTextLimitsTests {

    /** What keeps the texts without a {@code @Size} short, with those texts. */
    private static final Map<String, Set<String>> CHECKED = Map.ofEntries(
            Map.entry("a color's pattern (BoardValidation, MapService)", Set.of(
                    "AddObjectCommand.color", "AddStrokeCommand.color", "AddTokenCommand.color",
                    "AddWallCommand.color", "AddWallsCommand.color", "BackgroundColorCommand.color",
                    "CreatureDto.color", "GridColorCommand.color", "HatchingColorCommand.color", "Light.color",
                    "LightSettings.ambientLight", "StyleStrokesCommand.color", "StyleWallsCommand.color",
                    "UpdateObjectCommand.color", "UpdateTokenCommand.color")),
            Map.entry("BoardValidation: names, titles, texts and descriptions", Set.of(
                    "AddClockCommand.name", "AddHandoutCommand.title", "AddNoteCommand.title",
                    "AddObjectCommand.description", "AddObjectCommand.name", "AddTokenCommand.description",
                    "AddTokenCommand.label", "CombatEntriesCommand.NewEntry.label", "SquareScale.unit",
                    "UpdateClockCommand.name", "UpdateHandoutCommand.gmText", "UpdateHandoutCommand.playerText",
                    "UpdateHandoutCommand.title", "UpdateNoteCommand.gmText", "UpdateNoteCommand.playerText",
                    "UpdateNoteCommand.title", "UpdateObjectCommand.description", "UpdateObjectCommand.name",
                    "UpdateTokenCommand.label")),
            Map.entry("MapService.MAX_NAME_LENGTH", Set.of(
                    "AddMapCommand.name", "RenameMapCommand.name")),
            Map.entry("TravelMaps: the party's name, the sites' names and texts, and an encounter's table", Set.of(
                    "PartyLookCommand.name", "TravelEncounter.table", "TravelSiteDto.gmText", "TravelSiteDto.name",
                    "TravelSiteDto.playerText")),
            Map.entry("FloorValues.MAX_NAME", Set.of(
                    "FloorCommand.name")),
            Map.entry("Stairs.MAX_TAG_LENGTH (StairsTags)", Set.of(
                    "MakeStairsCommand.tag", "Stairs.Way.tag")),
            Map.entry("DiceNotation.MAX_LENGTH and DiceRolls.MAX_LABEL", Set.of(
                    "RollCommand.notation", "RollCommand.label")),
            Map.entry("ListNoun.checked, with the most characters of the list's names", Set.of(
                    "CampaignSkillDto.name", "CampaignStatDto.name", "CampaignStateDto.name", "CreatureDto.name",
                    "GearDto.name", "HitLocationDto.name", "HitLocationTableDto.name", "HitRoll.name")),
            Map.entry("CampaignStats.MAX_ABBREVIATION", Set.of(
                    "CampaignStatDto.abbreviation")),
            Map.entry("CampaignCreatures: the form, the description and where it is from", Set.of(
                    "CreatureDto.description", "CreatureDto.form", "CreatureSource.name")),
            Map.entry("CampaignCreatures.MAX_FORM_LENGTH, by CampaignTables", Set.of(
                    "CreatureRollRequest.forms[]")),
            Map.entry("CampaignGears: damage, skill and the skills changed", Set.of(
                    "GearDto.damage", "GearDto.skill", "GearEffects.SkillChange.name")),
            Map.entry("DerivedValues.MAX_NAME, and DiceExpression.MAX_LENGTH for the formula", Set.of(
                    "DerivedValue.name", "DerivedValue.formula")),
            Map.entry("InitiativeRules.MAX_FORMULA (InitiativeRolls)", Set.of(
                    "InitiativeRules.cardsDrawn", "InitiativeRules.formula", "InitiativeRules.surprisedFormula",
                    "InitiativeRules.ties[]", "InitiativeRules.turns", "InitiativeRules.withoutSheet")),
            Map.entry("TestRules.MAX_FORMULA and MAX_LEVEL_NAME (SheetTests)", Set.of(
                    "TestRules.Check.roll", "TestRules.Check.target", "TestRules.Difficulty.name",
                    "TestRules.Difficulty.target", "TestRules.Level.name", "TestRules.Level.when",
                    "TestRules.skillRoll", "TestRules.skillTarget", "TestRules.statRoll", "TestRules.statTarget")),
            Map.entry("SheetResources: names, formulas and rests", Set.of(
                    "Resource.formula", "Resource.name", "Rest.name")),
            Map.entry("SheetResources.MAX_REST_NAME, by TimeKeeper", Set.of(
                    "GameTime.restMinutes[]")),
            Map.entry("SheetFields: keys, labels and choices", Set.of(
                    "SheetField.choices[]", "SheetField.key", "SheetField.label")),
            Map.entry("SheetImporter.requireSize and remember", Set.of(
                    "SheetInput.description", "SheetInput.experience[]", "SheetInput.fields[]",
                    "SheetInput.Gear.damage", "SheetInput.Gear.name", "SheetInput.Gear.skill",
                    "SheetInput.Gear.skills[]", "SheetInput.Gear.stats[]", "SheetInput.heldExperience[]",
                    "SheetInput.Hp.locationAp[]", "SheetInput.Hp.locations[]", "SheetInput.Hp.table",
                    "SheetInput.resourceMax[]", "SheetInput.resources[]", "SheetInput.skills[]",
                    "SheetInput.stats[]")),
            Map.entry("SheetInput.Gear: only read, for whether it is a weapon", Set.of(
                    "SheetInput.Gear.type")),
            Map.entry("SheetLayoutCheck: lengths, and one of a few words", Set.of(
                    "SheetLayoutNode.align", "SheetLayoutNode.frame", "SheetLayoutNode.gap", "SheetLayoutNode.id",
                    "SheetLayoutNode.kind", "SheetLayoutNode.label", "SheetLayoutNode.look",
                    "SheetLayoutNode.modifierStyle", "SheetLayoutNode.name", "SheetLayoutNode.order[]",
                    "SheetLayoutNode.orientation", "SheetLayoutNode.part", "SheetLayoutNode.Size.mode",
                    "SheetLayoutNode.style", "SheetLayoutNode.text", "SheetLayoutNode.title",
                    "SheetLayoutNode.valueAlign")),
            Map.entry("one of a few words, anything else is refused", Set.of(
                    "CampaignStateDto.icon", "DerivedValue.section")),
            Map.entry("SessionService.MAX_NAME_LENGTH", Set.of(
                    "SessionNameDto.name")),
            Map.entry("DisplayNames.MAX_LENGTH", Set.of(
                    "UpdateUserRequest.displayName")),
            Map.entry("SiteNotices.MAX_LENGTH", Set.of(
                    "SiteNoticesController.NoticeRequest.text")),
            Map.entry("DiscordWebhook's pattern", Set.of(
                    "DiscordConnectRequest.link")),
            Map.entry("BackgroundDesignService.MAX_BYTES", Set.of(
                    "BackgroundDesignDto.design")),
            Map.entry("GeneratorUploads.MAX_FORM_CHARS", Set.of(
                    "GeneratorFormRequest.content")),
            Map.entry("GeneratorService.MAX_NAME_LENGTH", Set.of(
                    "TableJson.name")),
            Map.entry("a table as large as a request may be (rrpg.max-body), as a table's file is", Set.of(
                    "EntryJson.attributes[]", "EntryJson.attributes[][]", "EntryJson.expressions[]",
                    "EntryJson.forms[]", "EntryJson.limits[]", "EntryJson.parameters[]", "EntryJson.range",
                    "EntryJson.result", "EntryJson.weightMods[]", "TableJson.attributes[]",
                    "TableJson.attributes[][]", "TableJson.labels[]", "TableJson.parameters[]", "TableJson.type",
                    "TableJson.value")),
            Map.entry("only looked up among what there is, never kept", Set.of(
                    "AdminLimitsController.LimitsChange.values[]", "AdminLimitsController.LimitsChange.was[]",
                    "FromSampleRequest.key", "GeneratorRollRequest.table",
                    "Resource.rest", "RestRequest.rest",
                    "SetExperienceRequest.skill", "SheetRollCommand.difficulty", "SheetRollCommand.name")),
            Map.entry("RequestBodyLimit's small bodies of an open route; signed by Telegram", Set.of(
                    "TelegramSignIn.nonce", "TelegramSignIn.Result.firstName", "TelegramSignIn.Result.hash",
                    "TelegramSignIn.Result.lastName", "TelegramSignIn.Result.photoUrl",
                    "TelegramSignIn.Result.username")));

    @Test
    void everyTextSaysHowLongItMayBeOrIsListedWithItsCheck() {
        Set<String> without = IncomingTexts.all().entrySet().stream().filter(text -> text.getValue() == null)
                .map(Map.Entry::getKey).collect(Collectors.toCollection(TreeSet::new));

        assertThat(without).as("texts of a body without @Size: add it, or a check and the text's name to CHECKED")
                .containsExactlyInAnyOrderElementsOf(CHECKED.values().stream().flatMap(Set::stream).toList());
    }

    @Test
    void theTextsAreFoundInRequestsCommandsAndWhatTheyHold() {
        assertThat(IncomingTexts.all()).containsEntry("JoinSessionRequest.joinCode", 16)
                .containsEntry("LibraryLabelsRequest.sampleKeys[]", 61)
                .containsKeys("RollCommand.notation", "SheetInput.Hp.table", "GameTime.restMinutes[]");
    }
}
