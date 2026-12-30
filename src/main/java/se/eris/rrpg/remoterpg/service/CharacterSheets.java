package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignGear;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.SheetGear;
import se.eris.rrpg.remoterpg.domain.CharacterSheet.LocationHp;
import se.eris.rrpg.remoterpg.domain.SkillValue;
import se.eris.rrpg.remoterpg.domain.CharacterSheet.StatValue;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.HitLocation;
import se.eris.rrpg.remoterpg.domain.Resource;
import se.eris.rrpg.remoterpg.domain.ResourceValue;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TokenWeapon;
import se.eris.rrpg.remoterpg.domain.TokenWound;
import se.eris.rrpg.remoterpg.domain.WeaponStats;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.SetCurrentHpRequest;
import se.eris.rrpg.remoterpg.dto.SetExperienceRequest;
import se.eris.rrpg.remoterpg.dto.SetResourceRequest;
import se.eris.rrpg.remoterpg.dto.SetStatModifierRequest;
import se.eris.rrpg.remoterpg.dto.SheetGearRequest;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import static se.eris.rrpg.remoterpg.service.SheetImporter.*;

/**
 * PC/NPC character sheets: stat and skill values, experience in skills and max HP, from a sheet file, and current HP
 * and experience, kept as the campaign goes on. The GM sees and changes every sheet, a player those of the PCs they
 * control. Experience the GM gives is held, unseen by the players, until the GM grants it. What everybody may know of
 * a sheet, which locations are hurt, is copied onto the character's tokens as their wounds.
 * <p>
 * This is where sheets are changed; a sheet file is read by {@link SheetImporter}, what a sheet looks like and puts
 * on its tokens is {@link SheetProjection}, and archives are {@link SheetArchive}. Each command reads the campaign's
 * rules, stats and hit locations once ({@link SheetCampaigns}).
 * <p>
 * Reading the sheet a command changes holds the campaign's turn (see {@code CampaignStore}) for the rest of the
 * transaction, so another change of it waits rather than one of the two being lost, and the tokens it read are as
 * committed.
 */
@Slf4j
@Service
@Transactional
public class CharacterSheets {

    /**
     * A sheet change: the event for the GM, the one for the controlling players (without the held experience), and the
     * token updates for everybody.
     */
    public record Change(UUID sessionId, BoardEvent sheet, BoardEvent playerSheet, Set<UUID> owners,
                         List<BoardEvent> tokens) {

        /** The changed sheet as the actor may see it. */
        public CharacterSheetDto sheetFor(ParticipantPrincipal actor) {
            return (actor.isGm() ? sheet : playerSheet).sheet();
        }
    }

    private final CharacterSheetRepository sheets;
    private final GameSessionRepository sessions;
    private final TokenRepository tokens;
    private final CampaignGears campaignGears;
    private final SheetCampaigns campaigns;
    private final SheetProjection projection;
    private final ApplicationEventPublisher events;
    /** The campaign's tokens, and their characters' descriptions. */
    private final TokenCache tokenCache;
    /** For changes to several campaigns, one transaction each, in its turn (see {@link #refreshForTables}). */
    private final PlayState state;
    /** What is taken now, on top of the most the code takes. */
    private final Limits limits;
    private final PartyNames names;

    public CharacterSheets(CharacterSheetRepository sheets, GameSessionRepository sessions, TokenRepository tokens,
                           CampaignGears campaignGears, SheetCampaigns campaigns, SheetProjection projection,
                           TokenCache tokenCache, PlayState state, Limits limits, PartyNames names,
                           ApplicationEventPublisher events) {
        this.events = events;
        this.limits = limits;
        this.names = names;
        this.tokenCache = tokenCache;
        this.state = state;
        this.sheets = sheets;
        this.sessions = sessions;
        this.tokens = tokens;
        this.campaignGears = campaignGears;
        this.campaigns = campaigns;
        this.projection = projection;
    }

    /** The sheet of a token's character; empty if it has none yet. */
    @Transactional(readOnly = true)
    public CharacterSheetDto get(ParticipantPrincipal actor, UUID sessionId, UUID tokenId) {
        Token token = accessible(actor, sessionId, tokenId);
        return projection.dto(campaigns.load(sessionId), token.getCharacterId(),
                sheets.findIn(sessionId, token.getCharacterId()).orElse(null), actor.isGm());
    }

    /** The sheets the viewer may see: the GM every sheet in the campaign, a player those of the PCs they control. */
    @Transactional(readOnly = true)
    public @NonNull List<CharacterSheetDto> visible(ParticipantPrincipal actor, UUID sessionId) {
        Authorization.requireMember(actor, sessionId);
        Map<UUID, List<UUID>> byCharacter = new HashMap<>();
        Set<UUID> allowed = new HashSet<>();
        Set<UUID> pcs = new HashSet<>();
        for (TokenDto token : tokenCache.all(sessionId)) {
            byCharacter.computeIfAbsent(token.characterId(), _ -> new ArrayList<>()).add(token.id());
            if (actor.isGm() || BoardAccess.controls(actor, token.type(), token.ownerParticipantId())) {
                allowed.add(token.characterId());
            }
            if (token.type() == TokenType.PC) {
                pcs.add(token.characterId());
            }
        }
        SheetCampaign campaign = campaigns.load(sessionId);
        return sheets.findBySessionId(sessionId).stream()
                .filter(s -> allowed.contains(s.getCharacterId()))
                .map(s -> projection.dto(campaign, s.getCharacterId(), byCharacter.getOrDefault(s.getCharacterId(), List.of()), s,
                        actor.isGm(), pcs.contains(s.getCharacterId())))
                .toList();
    }

    /**
     * Replaces the sheet of a token's character with the one from a sheet file. Current HP is kept, capped at the new
     * max; hit locations new on the sheet start at full HP. A file without a description keeps the one there is.
     */
    public Change replace(ParticipantPrincipal actor, UUID sessionId, UUID tokenId, SheetInput input) {
        Token token = accessible(actor, sessionId, tokenId);
        CharacterSheet sheet = sheets.findIn(sessionId, token.getCharacterId())
                .orElseGet(() -> new CharacterSheet(token.getCharacterId(), sessionId));
        SheetCampaign campaign = campaigns.load(sessionId);
        apply(campaign, sheet, input, actor.isGm());
        remember(sheet, input);
        String before = sheet.getDescription();
        if (input.description() != null) {
            String description = BoardValidation.description(input.description());
            limits.requireLength(Limit.DESCRIPTION_LENGTH, "Description", description, before);
            sheet.setDescription(description);
        }
        sheets.save(sheet);
        return projection.change(campaign, token.getCharacterId(), sheet, !before.equals(sheet.getDescription()));
    }

    /**
     * Sets the current HP at a hit location, or the Total HP; from -999 up to the max. When the campaign has location
     * damage come off Total HP, a change at a location changes Total HP by as much (within the same limits).
     */
    public Change setCurrentHp(ParticipantPrincipal actor, UUID sessionId, UUID tokenId, SetCurrentHpRequest request) {
        Token token = accessible(actor, sessionId, tokenId);
        if (request == null) {
            throw Errors.badRequest("The current HP is required");
        }
        CharacterSheet sheet = sheetOf(sessionId, token);
        SheetCampaign campaign = campaigns.load(sessionId);
        int current = request.current();
        if (request.locationId() == null) {
            if (sheet.getTotalHpMax() == null) {
                throw Errors.badRequest("The character has no Total HP");
            }
            sheet.setTotalHpCurrent(currentHp(current, sheet.getTotalHpMax()));
        } else {
            LocationHp hp = sheet.getLocations().stream()
                    .filter(l -> l.getLocationId().equals(request.locationId())).findFirst()
                    .orElseThrow(() -> Errors.badRequest("The character has no HP at that hit location"));
            int before = hp.getCurrentHp();
            hp.setCurrentHp(currentHp(current, hp.getMaxHp()));
            CampaignRules rules = campaign.rules();
            if (rules.locationsReduceTotal() && rules.totalHpUsed() && sheet.getTotalHpMax() != null) {
                int was = sheet.getTotalHpCurrent() == null ? sheet.getTotalHpMax() : sheet.getTotalHpCurrent();
                int total = was + hp.getCurrentHp() - before;
                sheet.setTotalHpCurrent(Math.max(MIN_CURRENT_HP, Math.min(sheet.getTotalHpMax(), total)));
            }
        }
        sheets.save(sheet);
        return projection.change(campaign, token.getCharacterId(), sheet, false);
    }

    /**
     * Sets the experience a token's character has collected in one of its skills (by name, ignoring case), or adds to
     * it; it stays 0 or up. The GM changes the experience held in the skill instead.
     */
    public Change setExperience(ParticipantPrincipal actor, UUID sessionId, UUID tokenId, SetExperienceRequest request) {
        Token token = accessible(actor, sessionId, tokenId);
        if (request == null || request.skill() == null) {
            throw Errors.badRequest("The skill is required");
        }
        if ((request.experience() == null) == (request.add() == null)) {
            throw Errors.badRequest("Give either the experience or how much to add");
        }
        if (request.experience() != null && request.experience() < 0) {
            throw Errors.badRequest("Experience cannot be below 0");
        }
        CharacterSheet sheet = sheetOf(sessionId, token);
        List<SkillValue> skills = new ArrayList<>(sheet.getSkills());
        int index = IntStream.range(0, skills.size())
                .filter(i -> key(skills.get(i).name()).equals(key(request.skill()))).findFirst()
                .orElseThrow(() -> Errors.badRequest("The character has no skill " + request.skill()));
        SkillValue skill = skills.get(index);
        int before = actor.isGm() ? skill.heldExperience() : skill.experience();
        int after = request.experience() != null ? request.experience()
                : Math.clamp((long) before + request.add(), 0, Integer.MAX_VALUE);
        skills.set(index, actor.isGm() ? skill.withHeldExperience(after) : skill.withExperience(after));
        sheet.setSkills(List.copyOf(skills));
        sheets.save(sheet);
        return change(sessionId, token.getCharacterId(), sheet);
    }

    /**
     * What a change of a resource made: the sheet's change, the line to add to the Dice log for a resource everybody
     * sees (null: none, also when nothing changed or the change takes back an earlier one), and the line of the
     * caller's that it takes back ({@code undo}, null: none).
     */
    public record ResourceSet(Change change, ResourceLine line, UUID undo) {
    }

    /**
     * A Dice log line of a resource change: about the token, by its character's PC (else {@code hidden}, the GM's
     * only), named as {@link PartyNames} has it, from how much to how much; {@code key} tells which changes go on one
     * line.
     */
    public record ResourceLine(UUID tokenId, boolean hidden, String key, int from, int to, String token,
                               String resource) {

        /** What the line says, from how much there was before to how much there is after. */
        public @NonNull String text(int before, int after) {
            return "%s · %s %d → %d".formatted(token, resource, before, after);
        }
    }

    /**
     * Sets how much of one of the campaign's resources a token's character has, or adds to it. It stays 0 or up; a
     * player's change of their own PC stops at the maximum (keeping what the GM gave beyond it), the GM's at
     * {@link Resource#MOST}, and so does the change that takes back the caller's earlier one. A PC without a sheet
     * gets one.
     */
    public @NonNull ResourceSet setResource(ParticipantPrincipal actor, UUID sessionId, UUID tokenId,
                                            SetResourceRequest request) {
        Token token = accessible(actor, sessionId, tokenId);
        if (request == null || request.resourceId() == null) {
            throw Errors.badRequest("The resource is required");
        }
        if ((request.value() == null) == (request.add() == null)) {
            throw Errors.badRequest("Give either how much there is or how much to add");
        }
        SheetCampaign campaign = campaigns.load(sessionId);
        Resource resource = campaign.rules().resource(request.resourceId())
                .orElseThrow(() -> Errors.badRequest("The campaign has no such resource"));
        UUID characterId = token.getCharacterId();
        boolean pc = SheetProjection.isPc(tokens.findByCharacterId(sessionId, characterId));
        CharacterSheet sheet = sheets.findIn(sessionId, characterId)
                .orElseGet(() -> new CharacterSheet(characterId, sessionId));
        if (!SheetResources.has(resource, sheet, pc)) {
            throw Errors.badRequest(token.getLabel() + " has no " + resource.name());
        }
        Integer max = SheetResources.maxOf(resource, sheet,
                () -> DerivedValues.variables(campaign.stats(), campaign.rules().fields(), sheet)).value();
        int before = SheetResources.currentOf(resource, sheet, max);
        long wanted = request.value() != null ? (long) request.value() : (long) before + request.add();
        boolean capped = !actor.isGm() && request.undo() == null && max != null;
        int after = Math.clamp(wanted, 0, capped ? Math.max(max, before) : Resource.MOST);
        Map<UUID, ResourceValue> values = new HashMap<>(sheet.getResources());
        values.compute(resource.id(), (k, kept) -> new ResourceValue(after, kept == null ? null : kept.max()));
        sheet.setResources(values);
        sheets.save(sheet);
        Change change = projection.change(campaign, characterId, sheet, false);
        ResourceLine line = null;
        if (resource.everyone() && after != before && request.undo() == null) {
            RollDto.PcRoll about = pc ? names.inLog(token) : new RollDto.PcRoll(tokenId, token.getLabel(), List.of());
            line = new ResourceLine(about.tokenId(), !pc, characterId + "/" + resource.id(), before, after,
                    about.name(), resource.name());
        }
        return new ResourceSet(change, line, request.undo());
    }

    /**
     * Sets the temporary modifier of one of a token's character's stats, e.g. -4 while poisoned; 0 takes it away. The
     * stat with it stays from 0 to {@link SheetImporter#MAX_VALUE}.
     */
    public Change setStatModifier(ParticipantPrincipal actor, UUID sessionId, UUID tokenId,
                                  SetStatModifierRequest request) {
        Token token = accessible(actor, sessionId, tokenId);
        if (request == null || request.statId() == null || request.modifier() == null) {
            throw Errors.badRequest("The stat and the modifier are required");
        }
        CharacterSheet sheet = sheetOf(sessionId, token);
        StatValue stat = sheet.getStats().stream().filter(s -> s.getStatId().equals(request.statId())).findFirst()
                .orElseThrow(() -> Errors.badRequest("The character has no value for that stat"));
        long modified = (long) stat.getValue() + request.modifier();
        if (modified < 0 || modified > MAX_VALUE) {
            throw Errors.badRequest("A modified stat must be from 0 to " + MAX_VALUE);
        }
        stat.setModifier(request.modifier());
        sheets.save(sheet);
        return change(sessionId, token.getCharacterId(), sheet);
    }

    /**
     * Puts a copy of a piece of the campaign's gear on a token's character's sheet, on ({@code fromLibrary}), adds new
     * gear of the player's own, on unless it says otherwise ({@code add}), or turns a piece of its gear on or off
     * ({@code gearId} and {@code active}) or sets what is left of a weapon's durability ({@code gearId} and
     * {@code durability}, kept from 0 to its max). A character without a sheet gets one. Added gear whose name the
     * sheet already has is called "name 2" and so on; added weapons start at full durability unless they say otherwise.
     */
    public Change setGear(ParticipantPrincipal actor, UUID sessionId, UUID tokenId,
                          @Nullable SheetGearRequest request) {
        Token token = accessible(actor, sessionId, tokenId);
        long given = request == null ? 0 : Stream.of(request.fromLibrary(), request.gearId(), request.add())
                .filter(Objects::nonNull).count();
        if (given != 1) {
            throw Errors.badRequest("Give either the gear to add or the gear to turn on or off");
        }
        CharacterSheet sheet = sheets.findIn(sessionId, token.getCharacterId())
                .orElseGet(() -> new CharacterSheet(token.getCharacterId(), sessionId));
        SheetCampaign campaign = campaigns.load(sessionId); // read once, for the check and the change
        List<SheetGear> pieces = new ArrayList<>(sheet.getGear());
        if (request.fromLibrary() != null) {
            addFromLibrary(sessionId, pieces, request.fromLibrary());
        } else if (request.add() != null) {
            addOwn(campaign, pieces, request.add());
        } else {
            changePiece(pieces, request);
        }
        sheet.setGear(pieces);
        sheets.save(sheet);
        return projection.change(campaign, token.getCharacterId(), sheet, false);
    }

    /** Adds a copy of a piece of the campaign's gear to {@code pieces}, on and, if a weapon, at full durability. */
    private void addFromLibrary(UUID sessionId, List<SheetGear> pieces, UUID gearId) {
        CampaignGear template = campaignGears.get(sessionId, gearId);
        checkRoomForGear(pieces, 1);
        String name = uniqueGearName(pieces, template.getName());
        WeaponStats weapon = template.getWeapon();
        pieces.add(new SheetGear(UUID.randomUUID(), name, true, template.getEffects(),
                weapon == null ? null : weapon.withDurability(weapon.durabilityMax())));
    }

    /** Adds gear of the character's own to {@code pieces}, after checking it against the campaign's stats. */
    private static void addOwn(SheetCampaign campaign, List<SheetGear> pieces, List<GearDto> added) {
        CampaignGears.validate(added, campaign.stats().stream().map(CampaignStat::getId).collect(Collectors.toSet()));
        checkRoomForGear(pieces, added.size());
        for (GearDto g : added) {
            String name = uniqueGearName(pieces, g.name().trim());
            pieces.add(sheetGear(g, name, null));
        }
    }

    /** Turns the piece of {@code pieces} the request names on or off, or sets the durability it has left. */
    private static void changePiece(List<SheetGear> pieces, SheetGearRequest request) {
        if ((request.active() == null) == (request.durability() == null)) {
            throw Errors.badRequest("Give either whether the gear is on or the durability left");
        }
        int index = IntStream.range(0, pieces.size())
                .filter(i -> pieces.get(i).id().equals(request.gearId())).findFirst()
                .orElseThrow(() -> Errors.badRequest("The character has no such gear"));
        SheetGear gear = pieces.get(index);
        if (request.active() != null) {
            pieces.set(index, gear.withActive(request.active()));
        } else {
            WeaponStats weapon = gear.weapon();
            if (weapon == null || weapon.durabilityMax() == null) {
                throw Errors.badRequest(gear.name() + " has no durability");
            }
            pieces.set(index, gear.withWeapon(
                    weapon.withDurability(Math.clamp(request.durability(), 0, weapon.durabilityMax()))));
        }
    }

    private static void checkRoomForGear(List<SheetGear> gear, int added) {
        if (gear.size() + added > CampaignGears.MAX_GEAR) {
            throw Errors.badRequest("A sheet can have at most " + CampaignGears.MAX_GEAR + " pieces of gear");
        }
    }

    /** The name, or "name 2", "name 3"… when the sheet already has gear with it; at most the max length. */
    private static String uniqueGearName(List<SheetGear> gear, String name) {
        Set<String> taken = gear.stream().map(g -> key(g.name())).collect(Collectors.toSet());
        if (!taken.contains(key(name))) {
            return name;
        }
        for (int n = 2; ; n++) {
            String suffix = " " + n;
            String candidate = name.substring(0, Math.min(name.length(), CampaignGears.MAX_NAME - suffix.length()))
                    + suffix;
            if (!taken.contains(key(candidate))) {
                return candidate;
            }
        }
    }

    /** GM: grants the held experience of every character in the campaign; returns the sheets that had some. */
    public List<Change> grantAllHeldExperience(ParticipantPrincipal actor, UUID sessionId) {
        Authorization.requireGm(actor, sessionId);
        List<Change> changes = new ArrayList<>();
        SheetCampaign campaign = campaigns.load(sessionId); // read once for every sheet
        for (CharacterSheet sheet : sheets.findBySessionId(sessionId)) {
            if (grant(sheet)) {
                sheets.save(sheet);
                changes.add(projection.change(campaign, sheet.getCharacterId(), sheet, false));
            }
        }
        return changes;
    }

    /** @return whether any skill had held experience */
    private static boolean grant(CharacterSheet sheet) {
        if (sheet.getSkills().stream().noneMatch(s -> s.heldExperience() > 0)) {
            return false;
        }
        sheet.setSkills(sheet.getSkills().stream()
                .map(s -> s.heldExperience() == 0 ? s : s.withExperience((int) Math.min(Integer.MAX_VALUE,
                        (long) s.experience() + s.heldExperience())).withHeldExperience(0))
                .toList());
        return true;
    }

    /**
     * Gives a new character (whose token is about to be saved) its description and a sheet at full HP; nothing when it
     * has neither.
     *
     * @param input null for no sheet
     * @return the description, as kept
     */
    public String create(ParticipantPrincipal actor, UUID sessionId, UUID characterId, @Nullable SheetInput input,
                         String description) {
        String kept = BoardValidation.description(description);
        limits.requireLength(Limit.DESCRIPTION_LENGTH, "Description", kept, null);
        if (input == null && kept.isEmpty()) {
            return kept;
        }
        CharacterSheet sheet = new CharacterSheet(characterId, sessionId);
        if (input != null) {
            apply(campaigns.load(sessionId), sheet, input, actor.isGm());
            remember(sheet, input);
        }
        sheet.setDescription(kept);
        sheets.save(sheet);
        return kept;
    }

    /** Sets the description of an imported character, giving it a sheet if it has none. */
    public void describe(UUID sessionId, UUID characterId, String description) {
        CharacterSheet sheet = sheets.findIn(sessionId, characterId)
                .orElseGet(() -> new CharacterSheet(characterId, sessionId));
        sheet.setDescription(BoardValidation.description(description));
        sheets.save(sheet);
    }

    /**
     * Matches the sheet file last put on every sheet of the campaign to its stats and hit locations again, after they
     * changed; returns every sheet, with the wounds and weapons on its tokens.
     */
    public List<Change> refreshSheets(UUID sessionId) {
        // read once for every sheet
        return refreshSheets(campaigns.load(sessionId), sheets.findBySessionId(sessionId));
    }

    private List<Change> refreshSheets(SheetCampaign campaign, List<CharacterSheet> all) {
        List<Change> changes = new ArrayList<>();
        for (CharacterSheet sheet : all) {
            rematch(campaign, sheet);
            sheets.save(sheet);
            changes.add(projection.change(campaign, sheet.getCharacterId(), sheet, false));
        }
        return changes;
    }

    /** The sheets {@link #refreshSheetsAndWounds} matched again, and the other tokens whose wounds it put on again. */
    public record Refreshed(List<Change> sheets, List<BoardEvent> wounds) {
    }

    /**
     * As {@link #refreshSheets} and then {@link #refreshWounds}, e.g. after the hit point settings changed, against
     * one reading of the campaign, so that the derived values are worked out once for each sheet, within the one time
     * limit: the tokens of characters with a sheet get their wounds and weapons with their sheet's change, and only
     * the others have theirs put on again (none, as they have no sheet).
     */
    public @NonNull Refreshed refreshSheetsAndWounds(UUID sessionId) {
        SheetCampaign campaign = campaigns.load(sessionId);
        List<CharacterSheet> all = sheets.findBySessionId(sessionId);
        List<Change> changes = refreshSheets(campaign, all);
        Set<UUID> withSheets = all.stream().map(CharacterSheet::getCharacterId).collect(Collectors.toSet());
        List<BoardEvent> wounds = new ArrayList<>();
        for (Token token : tokens.findBySessionId(sessionId)) {
            if (!withSheets.contains(token.getCharacterId())) {
                BoardEvent event = projection.setWounds(token, List.of(), List.of());
                if (event != null) {
                    wounds.add(event);
                }
            }
        }
        return new Refreshed(changes, wounds);
    }

    /**
     * Sends the sheets of every campaign whose derived values roll on the tables of the project again, after its
     * tables changed (or it was deleted): their values, and the weapons their tokens show with those values filled
     * in. Each change is given to {@code publish}, and all of them returned. Each campaign in a transaction of its
     * own, in its turn, which it holds until its changes have been published: one transaction changes one campaign
     * (see {@code CampaignStore}), and the campaign's events go out in the order of its changes. So it runs in no
     * transaction of its own, which would only hold a connection meanwhile. The values are worked out before the turn
     * is taken, and are kept for it, so that who plays does not wait for them. Several changes of a project in a row
     * are to be refreshed for together ({@link TableRefreshes}). A campaign it fails for is told of in the log, and
     * the others are sent theirs all the same.
     *
     * @param outdated told when sheets were sent although another of their campaign's projects had changed since they
     *                 were worked out: they may be older than those sent for that, so the campaign
     *                 it is given is to be sent its sheets once more ({@link #refreshCampaign})
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public List<Change> refreshForTables(UUID projectId, Consumer<Change> publish, Consumer<UUID> outdated) {
        List<Change> changes = new ArrayList<>();
        boolean failed = false;
        for (GameSession found : sessions.findByRulesContaining(projectId.toString())) {
            CampaignRules rules = found.getRules();
            if (rules.tablesProjectIds().contains(projectId) && !rules.derivedValues().isEmpty()) {
                try {
                    refresh(found.getId(), projectId, change -> {
                        publish.accept(change);
                        changes.add(change);
                    }, outdated);
                } catch (RuntimeException e) {
                    String message = "The sheets of campaign {} were not sent again after a change of its tables";
                    if (failed) {
                        log.error(message + ": {}", found.getId(), e.toString()); // the first one tells where
                    } else {
                        log.error(message, found.getId(), e);
                    }
                    failed = true;
                }
            }
        }
        return changes;
    }

    /** Who working out the campaign's sheets counts for (see {@link HeavyWork#keyOf}). */
    String whoseWork(UUID sessionId) {
        return HeavyWork.campaignKeyOf(sessionId, state);
    }

    /** As {@link #refreshForTables}, for one campaign, whichever of its projects changed. */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public void refreshCampaign(UUID sessionId, Consumer<Change> publish, Consumer<UUID> outdated) {
        refresh(sessionId, null, publish, outdated);
    }

    private void refresh(UUID sessionId, @Nullable UUID projectId, Consumer<Change> publish,
                         Consumer<UUID> outdated) {
        long from = System.nanoTime();
        Sent sent;
        int tries = 0;
        do {
            int now = ++tries;
            sent = refreshed(sessionId, projectId,
                    () -> isLastTry(now, Duration.ofNanos(System.nanoTime() - from)), publish);
        } while (sent == Sent.NOT);
        if (sent == Sent.PERHAPS_OLD) {
            outdated.accept(sessionId);
        }
    }

    /** What became of a campaign's sheets once they were worked out. */
    private enum Sent { AS_THEY_ARE, PERHAPS_OLD, NOT }

    /** How many times a campaign's sheets are worked out for one change when its other projects change meanwhile. */
    static final int MOST_TRIES = 3;
    /** They are not worked out again once that has taken so long: it counts for the campaign's owner. */
    static final Duration LONGEST_TRYING = Duration.ofSeconds(3);

    static boolean isLastTry(int tries, Duration spent) {
        return tries >= MOST_TRIES || spent.compareTo(LONGEST_TRYING) >= 0;
    }

    /**
     * Works out a campaign's sheets and then, in its turn, has them published. When another of its projects than
     * {@code projectId} changed meanwhile they are to be worked out again, which would keep the players waiting in the
     * turn: nothing is done in the turn then, unless it is the {@code last} time, when they are published anyway.
     */
    private Sent refreshed(UUID sessionId, @Nullable UUID projectId, BooleanSupplier last, Consumer<Change> publish) {
        AtomicReference<SheetCampaign> before = new AtomicReference<>();
        state.beforeCampaignTurn(sessionId, () -> before.set(workOut(sessionId)));
        AtomicReference<Sent> sent = new AtomicReference<>(Sent.AS_THEY_ARE);
        state.inCampaignTurn(sessionId, () -> {
            if (sessions.findById(sessionId).isEmpty()) {
                return List.<Change>of(); // deleted meanwhile; the others are gone through
            }
            SheetCampaign now = campaigns.load(sessionId);
            if (projection.outdated(now, before.get(), projectId)) {
                if (!last.getAsBoolean()) {
                    sent.set(Sent.NOT);
                    return List.<Change>of();
                }
                sent.set(Sent.PERHAPS_OLD);
            }
            SheetCampaign campaign = now.after(before.get());
            return sheets.findBySessionId(sessionId).stream()
                    .map(sheet -> projection.change(campaign, sheet.getCharacterId(), sheet, false))
                    .toList();
        }, made -> made.forEach(publish));
        return sent.get();
    }

    /** Works out the derived values of the campaign's sheets; the campaign with them, null when it is gone. */
    private @Nullable SheetCampaign workOut(UUID sessionId) {
        if (sessions.findById(sessionId).isEmpty()) {
            return null;
        }
        SheetCampaign campaign = campaigns.load(sessionId);
        sheets.findBySessionId(sessionId).forEach(sheet -> projection.derivedValues(campaign, sheet));
        campaign.rest(); // the wait for the turn may be long
        return campaign;
    }

    /** Puts the wounds of every character in the campaign on its tokens again, e.g. after hit point settings changed. */
    public List<BoardEvent> refreshWounds(UUID sessionId) {
        Map<UUID, CharacterSheet> bySheet = sheets.findBySessionId(sessionId).stream()
                .collect(Collectors.toMap(CharacterSheet::getCharacterId, Function.identity()));
        SheetCampaign campaign = campaigns.load(sessionId);
        List<BoardEvent> events = new ArrayList<>();
        // worked out once for each character, however many tokens (copies) it has
        Map<UUID, List<TokenWound>> wounds = new HashMap<>();
        // null, kept as such, when the tokens keep the weapons they have (see SheetProjection.tokenWeapons)
        Map<UUID, List<TokenWeapon>> weapons = new HashMap<>();
        for (Token token : tokens.findBySessionId(sessionId)) {
            CharacterSheet sheet = bySheet.get(token.getCharacterId());
            if (!weapons.containsKey(token.getCharacterId())) {
                weapons.put(token.getCharacterId(), projection.tokenWeapons(campaign, sheet));
            }
            BoardEvent event = projection.setWounds(token,
                    wounds.computeIfAbsent(token.getCharacterId(), _ -> SheetProjection.wounds(campaign, sheet)),
                    weapons.get(token.getCharacterId()));
            if (event != null) {
                events.add(event);
            }
        }
        return events;
    }

    /**
     * Renames skills on every sheet of the campaign that has them (by old name, ignoring case), unless the sheet also
     * has a skill of the new name already; returns the sheets changed.
     */
    public List<Change> renameSkills(UUID sessionId, Map<String, String> newByOldName) {
        if (newByOldName.isEmpty()) {
            return List.of();
        }
        Map<String, String> renames = new HashMap<>();
        newByOldName.forEach((old, name) -> renames.put(key(old), name));
        List<Change> changes = new ArrayList<>();
        SheetCampaign campaign = campaigns.load(sessionId); // read once for every sheet
        for (CharacterSheet sheet : sheets.findBySessionId(sessionId)) {
            List<SkillValue> list = new ArrayList<>(sheet.getSkills());
            Set<String> had = list.stream().map(s -> key(s.name())).collect(Collectors.toSet());
            boolean changed = false;
            for (int i = 0; i < list.size(); i++) {
                SkillValue skill = list.get(i);
                String name = renames.get(key(skill.name()));
                boolean taken = name != null && !key(name).equals(key(skill.name())) && had.contains(key(name));
                if (name != null && !taken && !name.equals(skill.name())) {
                    list.set(i, skill.withName(name));
                    changed = true;
                }
            }
            if (changed) {
                sheet.setSkills(List.copyOf(list));
                sheets.save(sheet);
                changes.add(projection.change(campaign, sheet.getCharacterId(), sheet, false));
            }
        }
        return changes;
    }

    /** Deletes the sheets of characters that no longer have a token. */
    public void deleteOrphans(UUID sessionId) {
        sheets.deleteOrphans(sessionId);
    }

    /**
     * The sheet the token's character would be left without once the token is deleted (it is its character's last
     * token), loaded whole so it can be kept after the deletion, for an undo to put back; empty otherwise.
     */
    public Optional<CharacterSheet> orphanedWithout(Token token) {
        boolean others = tokens.findByCharacterId(token.getSessionId(), token.getCharacterId()).stream()
                .anyMatch(t -> !t.getId().equals(token.getId()));
        if (others) {
            return Optional.empty();
        }
        // A copy of its own, so that nothing done to the transaction's copy after the deletion changes what is kept.
        return sheets.findIn(token.getSessionId(), token.getCharacterId()).map(sheets::copyOf);
    }

    /**
     * Puts back a sheet deleted with its character's last token (see {@link #orphanedWithout}), as it was, unless the
     * character has one again. What the campaign deleted meanwhile is left out of it, as deleting it did on the sheets
     * that were there: the values of stats it no longer has, the HP of hit locations it no longer has, and a hit
     * location table that is gone (the sheet then uses the first).
     */
    public void restore(CharacterSheet sheet) {
        if (sheets.findIn(sheet.getSessionId(), sheet.getCharacterId()).isPresent()) {
            return;
        }
        SheetCampaign campaign = campaigns.load(sheet.getSessionId());
        Set<UUID> stats = campaign.stats().stream().map(CampaignStat::getId).collect(Collectors.toSet());
        Set<UUID> locations = campaign.tables().locations().values().stream().flatMap(List::stream)
                .map(HitLocation::getId).collect(Collectors.toSet());
        sheet.getStats().removeIf(value -> !stats.contains(value.getStatId()));
        sheet.getLocations().removeIf(hp -> !locations.contains(hp.getLocationId()));
        UUID table = sheet.getHitLocationTableId();
        if (table != null && campaign.tables().list().stream().noneMatch(t -> t.getId().equals(table))) {
            sheet.setHitLocationTableId(null);
        }
        sheets.insert(sheet); // its own id again
    }

    /**
     * The weapons a character's sheet has on, for a new token of it. Those that read a derived value that could not be
     * worked out in time hold its reference as written until the sheets are worked out once more, soon after.
     */
    @Transactional(readOnly = true)
    public List<TokenWeapon> weapons(UUID characterId) {
        CharacterSheet sheet = sheets.findById(characterId).orElse(null);
        if (sheet == null) {
            return List.of();
        }
        SheetCampaign campaign = campaigns.load(sheet.getSessionId());
        List<TokenWeapon> weapons = projection.tokenWeapons(campaign, sheet);
        if (weapons != null) {
            return weapons;
        }
        events.publishEvent(new WeaponsNotWorkedOut(sheet.getSessionId()));
        return projection.weapons(campaign, sheet);
    }

    private Token accessible(ParticipantPrincipal actor, UUID sessionId, @Nullable UUID tokenId) {
        Authorization.requireMember(actor, sessionId);
        Token token = tokenId == null ? null : tokens.findById(tokenId)
                .filter(t -> t.getSessionId().equals(sessionId)).orElse(null);
        if (token == null) {
            throw Errors.notFound("Token not found");
        }
        if (!actor.isGm() && !BoardAccess.controls(actor, token)) {

            throw Errors.forbidden("You can only see the sheets of the PCs you control");
        }
        return token;
    }

    /** The sheet of the token's character; 400 when it has none. */
    private @NonNull CharacterSheet sheetOf(UUID sessionId, Token token) {
        return sheets.findIn(sessionId, token.getCharacterId())
                .orElseThrow(() -> Errors.badRequest("The character has no sheet"));
    }

    private Change change(UUID sessionId, UUID characterId, CharacterSheet sheet) {
        return projection.change(campaigns.load(sessionId), characterId, sheet, false);
    }
}
