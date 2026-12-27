package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.dice.DiceNotation;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.SheetGear;
import se.eris.rrpg.remoterpg.domain.SkillValue;
import se.eris.rrpg.remoterpg.domain.TestRules;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.SheetRollCommand;
import se.eris.rrpg.remoterpg.generator.engine.RollBudget;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.function.IntUnaryOperator;

/**
 * Rolls from a PC/NPC's sheet: a test of a skill or a stat, rolled and judged by the campaign's {@link TestRules}, or a
 * weapon's damage. The value is read from the sheet as it shows it now, with its temporary modifiers and the gear that
 * is on, so a client says only what is rolled. The roll goes into the dice log under the PC/NPC's name ({@link
 * PartyNames}); one from an NPC's sheet is hidden, for the GM to show when they choose.
 */
@Service
@Transactional(readOnly = true)
public class SheetRolls {

    private final TokenRepository tokens;
    private final CharacterSheetRepository sheets;
    private final SheetCampaigns campaigns;
    private final SheetProjection projection;
    private final DiceRolls dice;
    private final PartyNames names;
    private final IntUnaryOperator random;

    @Autowired
    public SheetRolls(TokenRepository tokens, CharacterSheetRepository sheets, SheetCampaigns campaigns,
                      SheetProjection projection, DiceRolls dice, PartyNames names) {
        this(tokens, sheets, campaigns, projection, dice, names, secure());
    }

    /** With these dice, for tests. */
    SheetRolls(TokenRepository tokens, CharacterSheetRepository sheets, SheetCampaigns campaigns,
               SheetProjection projection, DiceRolls dice, PartyNames names, IntUnaryOperator random) {
        this.tokens = tokens;
        this.sheets = sheets;
        this.campaigns = campaigns;
        this.projection = projection;
        this.dice = dice;
        this.names = names;
        this.random = random;
    }

    private static IntUnaryOperator secure() {
        SecureRandom secure = new SecureRandom();
        return sides -> secure.nextInt(sides) + 1;
    }

    /**
     * Rolls what the command names on the token's sheet and adds it to the campaign's dice log: the GM may roll from
     * every sheet, a player from those of the PCs they control.
     *
     * @throws org.springframework.web.server.ResponseStatusException 404 when the token is not in the campaign, 403
     *                                                                when the player does not control it, 400 when its
     *                                                                character has no sheet, the sheet has no such
     *                                                                skill, stat or weapon, or a formula cannot be
     *                                                                worked out
     */
    public RollDto roll(ParticipantPrincipal actor, UUID sessionId, SheetRollCommand cmd) {
        Authorization.requireMember(actor, sessionId);
        if (cmd.kind() == null || cmd.name() == null) {
            throw Errors.badRequest("Say what to roll");
        }
        Token token = cmd.tokenId() == null ? null : tokens.findById(cmd.tokenId())
                .filter(t -> t.getSessionId().equals(sessionId)).orElse(null);
        if (token == null) {
            throw Errors.notFound("Token not found");
        }
        if (!actor.isGm() && !BoardAccess.controls(actor, token)) {
            throw Errors.forbidden("You can only roll from the sheets of the PCs you control");
        }
        CharacterSheet sheet = token.getCharacterId() == null ? null
                : sheets.findIn(sessionId, token.getCharacterId()).orElse(null);
        if (sheet == null) {
            throw Errors.badRequest("The character has no sheet");
        }
        int mod = cmd.mod() == null ? 0 : cmd.mod();
        if (!BoardValidation.within(mod, SheetRollCommand.MAX_MOD)) {
            throw Errors.badRequest("A roll's modifier is at most %d either way".formatted(SheetRollCommand.MAX_MOD));
        }
        SheetCampaign campaign = campaigns.load(sessionId);
        Rolled rolled;
        try {
            rolled = switch (cmd.kind()) {
                case SKILL -> skill(campaign, sheet, cmd.name(), cmd.difficulty(), mod);
                case STAT -> stat(campaign, sheet, cmd.name(), cmd.difficulty(), mod);
                case DAMAGE -> damage(campaign, sheet, cmd.name());
            };
        } catch (RollBudget.RollTooLargeException e) {
            throw Errors.badRequest(DerivedValues.NOT_IN_TIME);
        } catch (IllegalArgumentException | IllegalStateException e) {
            throw Errors.badRequest(e.getMessage());
        }
        boolean npc = token.getType() == TokenType.NPC;
        RollDto.PcRoll by = npc ? new RollDto.PcRoll(token.getId(), token.getLabel(), List.of()) : names.inLog(token);
        RollDto roll = new RollDto(UUID.randomUUID(), actor.participantId(), by.name(), rolled.notation(),
                rolled.results(), npc, Instant.now(), List.of(), false, rolled.label(), by.tokenId());
        return dice.log(sessionId, roll);
    }

    /** What was rolled: the formula or dice as written, the results, and what the dice log says it was for. */
    private record Rolled(String notation, List<DiceNotation.RolledRoll> results, String label) {
    }

    private @NonNull Rolled skill(SheetCampaign campaign, CharacterSheet sheet, String name, String difficulty,
                                  int mod) {
        SkillValue skill = sheet.getSkills().stream().filter(s -> s.name().equalsIgnoreCase(name.strip()))
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("The sheet has no skill " + name.strip()));
        int value = Math.max(0, skill.value() + sheet.gearSkillChange(skill.name()));
        return test(campaign, sheet, false, skill.name(), value, difficulty, mod);
    }

    private @NonNull Rolled stat(SheetCampaign campaign, CharacterSheet sheet, String id, String difficulty, int mod) {
        UUID statId;
        try {
            statId = UUID.fromString(id.strip());
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("There is no such stat", e);
        }
        CampaignStat stat = campaign.stats().stream().filter(s -> s.getId().equals(statId)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("There is no such stat"));
        CharacterSheet.StatValue held = sheet.getStats().stream().filter(v -> v.getStatId().equals(statId))
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("The sheet has no value for " + stat.getName()));
        int value = Math.max(0, held.getValue() + held.getModifier() + sheet.gearStatChange(statId));
        return test(campaign, sheet, true, stat.getName(), value, difficulty, mod);
    }

    /**
     * Rolls the test, labeled in the dice log with what was rolled and its value, then the difficulty unless it is the
     * first (the one used unless another is chosen) and the modifier unless 0: "Lyssna 13, Svår, −2".
     */
    private @NonNull Rolled test(SheetCampaign campaign, CharacterSheet sheet, boolean stat, String name, int value,
                                 String difficultyName, int mod) {
        TestRules rules = campaign.session().getRules().tests();
        TestRules.Difficulty difficulty = rules.difficulty(difficultyName);
        DiceNotation.RolledRoll result = SheetTests.roll(rules, stat, value, difficulty, mod,
                SheetFormulas.variables(projection, campaign, sheet), random);
        StringBuilder label = new StringBuilder(name).append(' ').append(value);
        if (difficulty != null && difficulty != rules.difficulties().getFirst()) {
            label.append(", ").append(difficulty.name());
        }
        if (mod != 0) {
            label.append(", ").append(mod > 0 ? "+" + mod : "\u2212" + -mod);
        }
        return new Rolled(rules.roll(stat), List.of(result), label.toString());
    }

    private @NonNull Rolled damage(SheetCampaign campaign, CharacterSheet sheet, String gearId) {
        SheetGear weapon = sheet.getGear().stream()
                .filter(g -> g.id() != null && g.id().toString().equals(gearId.strip()))
                .filter(g -> g.active() && g.weapon() != null)
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("The sheet has no such weapon on"));
        String damage = weapon.weapon().damage();
        if (damage == null || damage.isBlank()) {
            throw new IllegalArgumentException(weapon.name() + " has no damage");
        }
        if (DerivedValues.hasReference(damage)) {
            List<CharacterSheetDto.Value> values = projection.derivedValues(campaign, sheet);
            DerivedValues.referredTo(damage, values, DerivedValues::tooLarge).ifPresent(value -> {
                throw new IllegalArgumentException(value.error()); // never rolled without what is missing
            });
            damage = DerivedValues.fillIn(damage, values);
        }
        DiceNotation.Result rolled = DiceNotation.parse(damage).roll(random);
        String name = DerivedValues.hasReference(weapon.name())
                ? DerivedValues.fillIn(weapon.name(), projection.derivedValues(campaign, sheet)) : weapon.name();
        return new Rolled(damage.strip(), rolled.rolls(), name + " damage");
    }
}
