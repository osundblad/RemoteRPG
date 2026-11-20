package se.eris.rrpg.remoterpg.service;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignGear;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.CharacterSheet.Gear;
import se.eris.rrpg.remoterpg.domain.CharacterSheet.LocationHp;
import se.eris.rrpg.remoterpg.domain.CharacterSheet.SkillValue;
import se.eris.rrpg.remoterpg.domain.CharacterSheet.StatValue;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.HitLocation;
import se.eris.rrpg.remoterpg.domain.HitLocationTable;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TokenWeapon;
import se.eris.rrpg.remoterpg.domain.TokenWound;
import se.eris.rrpg.remoterpg.domain.WeaponStats;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.GearEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.LocationHpEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.SheetEntry;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.SetCurrentHpRequest;
import se.eris.rrpg.remoterpg.dto.SetExperienceRequest;
import se.eris.rrpg.remoterpg.dto.SetStatModifierRequest;
import se.eris.rrpg.remoterpg.dto.SheetGearRequest;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.repository.CampaignStatRepository;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.HitLocationRepository;
import se.eris.rrpg.remoterpg.repository.HitLocationTableRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import tools.jackson.databind.json.JsonMapper;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import java.util.stream.Stream;

/**
 * PC/NPC character sheets: stat and skill values, experience in skills and max HP, from a sheet file, and current HP
 * and experience, kept as the campaign goes on. The GM sees and changes every sheet, a player those of the PCs they
 * control. Experience the GM gives is held, unseen by the players, until the GM grants it. What everybody may know of
 * a sheet, which locations are hurt, is copied onto the character's tokens as their wounds.
 */
@Service
@Transactional
public class CharacterSheets {

    public static final int MAX_VALUE = 999;

    private static final JsonMapper JSON = JsonMapper.builder().build();
    public static final int MIN_CURRENT_HP = -999;
    public static final int MAX_SKILLS = 100;
    public static final int MAX_SKILL_NAME = 40;
    /**
     * The most entries a sheet file may give of any one kind (stats, skills, experience, gear, weapons, hit locations,
     * a piece of gear's changes), and the longest any of its names may be. Far beyond a real sheet; the file is kept
     * as it was given, to be matched again when the campaign's stats change, so it must not be of any size.
     */
    static final int MAX_SHEET_ENTRIES = 300;
    static final int MAX_SHEET_NAME = 100;
    /** The longest name a token's copy of a weapon keeps (its column). */
    private static final int MAX_TOKEN_WEAPON_NAME = 40;
    /** The name Total HP goes by among a token's wounds. */
    public static final String TOTAL_HP = "Total HP";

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
    private final CampaignStatRepository stats;
    private final HitLocationTableRepository tables;
    private final HitLocationRepository locations;
    private final GameSessionRepository sessions;
    private final TokenRepository tokens;
    private final CampaignGears campaignGears;

    private final GeneratorService generator;
    /** To read a character's tokens again once their sheet is locked (see {@link #lockSheet}). */
    @PersistenceContext
    private EntityManager entityManager;

    public CharacterSheets(CharacterSheetRepository sheets, CampaignStatRepository stats,
                           HitLocationTableRepository tables, HitLocationRepository locations,
                           GameSessionRepository sessions, TokenRepository tokens, CampaignGears campaignGears,
                           GeneratorService generator) {
        this.campaignGears = campaignGears;
        this.generator = generator;
        this.sheets = sheets;
        this.stats = stats;
        this.tables = tables;
        this.locations = locations;
        this.sessions = sessions;
        this.tokens = tokens;
    }

    /** The sheet of a token's character; empty if it has none yet. */
    @Transactional(readOnly = true)
    public CharacterSheetDto get(ParticipantPrincipal actor, UUID sessionId, UUID tokenId) {
        Token token = accessible(actor, sessionId, tokenId);
        return dto(token.getCharacterId(), sheets.findById(token.getCharacterId()).orElse(null), actor.isGm());
    }

    /** The sheets the viewer may see: the GM every sheet in the campaign, a player those of the PCs they control. */
    @Transactional(readOnly = true)
    public List<CharacterSheetDto> visible(ParticipantPrincipal actor, UUID sessionId) {
        Access.requireMember(actor, sessionId);
        Map<UUID, List<Token>> byCharacter = new HashMap<>();
        Set<UUID> allowed = new HashSet<>();
        for (Token token : tokens.findBySessionId(sessionId)) {
            byCharacter.computeIfAbsent(token.getCharacterId(), _ -> new ArrayList<>()).add(token);
            if (actor.isGm() || (token.getType() == TokenType.PC
                    && actor.participantId().equals(token.getOwnerParticipantId()))) {
                allowed.add(token.getCharacterId());
            }
        }
        return sheets.findBySessionId(sessionId).stream()
                .filter(s -> allowed.contains(s.getCharacterId()))
                .map(s -> dto(s.getCharacterId(), byCharacter.getOrDefault(s.getCharacterId(), List.of()), s,
                        actor.isGm()))
                .toList();
    }

    /**
     * Replaces the sheet of a token's character with the one from a sheet file. Current HP is kept, capped at the new
     * max; hit locations new on the sheet start at full HP. A file without a description keeps the one there is.
     */
    public Change replace(ParticipantPrincipal actor, UUID sessionId, UUID tokenId, SheetInput input) {
        Token token = accessible(actor, sessionId, tokenId);
        CharacterSheet sheet = lockSheet(token)
                .orElseGet(() -> new CharacterSheet(token.getCharacterId(), sessionId));
        apply(sheet, input, actor.isGm());
        remember(sheet, input);
        String before = sheet.getDescription();
        if (input.description() != null) {
            sheet.setDescription(BoardValidation.description(input.description()));
        }
        sheets.save(sheet);
        return change(sessionId, token.getCharacterId(), sheet, !before.equals(sheet.getDescription()));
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
        CharacterSheet sheet = lockSheet(token)
                .orElseThrow(() -> Errors.badRequest("The character has no sheet"));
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
            CampaignRules rules = sessions.findById(sessionId).orElseThrow().getRules();
            if (rules.locationsReduceTotal() && rules.totalHpUsed() && sheet.getTotalHpMax() != null) {
                int was = sheet.getTotalHpCurrent() == null ? sheet.getTotalHpMax() : sheet.getTotalHpCurrent();
                int total = was + hp.getCurrentHp() - before;
                sheet.setTotalHpCurrent(Math.max(MIN_CURRENT_HP, Math.min(sheet.getTotalHpMax(), total)));
            }
        }
        sheets.save(sheet);
        return change(sessionId, token.getCharacterId(), sheet);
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
        CharacterSheet sheet = lockSheet(token)
                .orElseThrow(() -> Errors.badRequest("The character has no sheet"));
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
     * Sets the temporary modifier of one of a token's character's stats, e.g. -4 while poisoned; 0 takes it away. The
     * stat with it stays from 0 to {@link #MAX_VALUE}.
     */
    public Change setStatModifier(ParticipantPrincipal actor, UUID sessionId, UUID tokenId,
                                  SetStatModifierRequest request) {
        Token token = accessible(actor, sessionId, tokenId);
        if (request == null || request.statId() == null || request.modifier() == null) {
            throw Errors.badRequest("The stat and the modifier are required");
        }
        CharacterSheet sheet = lockSheet(token)
                .orElseThrow(() -> Errors.badRequest("The character has no sheet"));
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
    public Change setGear(ParticipantPrincipal actor, UUID sessionId, UUID tokenId, SheetGearRequest request) {
        Token token = accessible(actor, sessionId, tokenId);
        long given = request == null ? 0 : Stream.of(request.fromLibrary(), request.gearId(), request.add())
                .filter(Objects::nonNull).count();
        if (given != 1) {
            throw Errors.badRequest("Give either the gear to add or the gear to turn on or off");
        }
        CharacterSheet sheet = lockSheet(token)
                .orElseGet(() -> new CharacterSheet(token.getCharacterId(), sessionId));
        if (request.fromLibrary() != null) {
            CampaignGear template = campaignGears.get(sessionId, request.fromLibrary());
            checkRoomForGear(sheet, 1);
            String name = uniqueGearName(sheet, template.getName());
            WeaponStats weapon = template.getWeapon();
            sheet.getGear().add(new Gear(UUID.randomUUID(), name, true, template.getEffects(),
                    weapon == null ? null : weapon.withDurability(weapon.durabilityMax())));
        } else if (request.add() != null) {
            CampaignGears.validate(request.add(), stats.findBySessionIdOrderBySortOrder(sessionId).stream()
                    .map(CampaignStat::getId).collect(Collectors.toSet()));
            checkRoomForGear(sheet, request.add().size());
            for (GearDto g : request.add()) {
                String name = uniqueGearName(sheet, g.name().trim());
                sheet.getGear().add(sheetGear(g, name, null));
            }
        } else {
            if ((request.active() == null) == (request.durability() == null)) {
                throw Errors.badRequest("Give either whether the gear is on or the durability left");
            }
            Gear gear = sheet.getGear().stream().filter(g -> g.getId().equals(request.gearId())).findFirst()
                    .orElseThrow(() -> Errors.badRequest("The character has no such gear"));
            if (request.active() != null) {
                gear.setActive(request.active());
            } else {
                WeaponStats weapon = gear.getWeapon();
                if (weapon == null || weapon.durabilityMax() == null) {
                    throw Errors.badRequest(gear.getName() + " has no durability");
                }
                gear.setWeapon(weapon.withDurability(Math.clamp(request.durability(), 0, weapon.durabilityMax())));
            }
        }
        sheets.save(sheet);
        return change(sessionId, token.getCharacterId(), sheet);
    }

    /**
     * A sheet's copy of the gear, on unless it says otherwise. A weapon has the durability it gives, else what
     * {@code before} (the weapon it replaces, or null) had left, capped at the max, else all of it.
     */
    private static Gear sheetGear(GearDto g, String name, Gear before) {
        WeaponStats weapon = g.weaponStats();
        if (weapon != null) {
            Integer max = weapon.durabilityMax();
            Integer left = weapon.durability();
            Integer had = before == null || before.getWeapon() == null ? null : before.getWeapon().durability();
            if (left == null && max != null) {
                left = had == null ? max : Math.min(had, max);
            }
            weapon = weapon.withDurability(max == null ? null : left);
        }
        return new Gear(UUID.randomUUID(), name, !Boolean.FALSE.equals(g.active()), g.effects(), weapon);
    }

    private static void checkRoomForGear(CharacterSheet sheet, int added) {
        if (sheet.getGear().size() + added > CampaignGears.MAX_GEAR) {
            throw Errors.badRequest("A sheet can have at most " + CampaignGears.MAX_GEAR + " pieces of gear");
        }
    }

    /** The name, or "name 2", "name 3"… when the sheet already has gear with it; at most the max length. */
    private static String uniqueGearName(CharacterSheet sheet, String name) {
        Set<String> taken = sheet.getGear().stream().map(g -> key(g.getName())).collect(Collectors.toSet());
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

    /** GM: adds the experience held in each skill of a token's character to what the player sees. */
    public Change grantHeldExperience(ParticipantPrincipal actor, UUID sessionId, UUID tokenId) {
        Access.requireGm(actor, sessionId);
        Token token = accessible(actor, sessionId, tokenId);
        CharacterSheet sheet = lockSheet(token)
                .orElseThrow(() -> Errors.badRequest("The character has no sheet"));
        grant(sheet);
        sheets.save(sheet);
        return change(sessionId, token.getCharacterId(), sheet);
    }

    /** GM: grants the held experience of every character in the campaign; returns the sheets that had some. */
    public List<Change> grantAllHeldExperience(ParticipantPrincipal actor, UUID sessionId) {
        Access.requireGm(actor, sessionId);
        List<Change> changes = new ArrayList<>();
        Context context = context(sessionId); // read once for every sheet
        for (CharacterSheet sheet : sheets.findBySessionIdForUpdate(sessionId)) {
            if (grant(sheet)) {
                sheets.save(sheet);
                changes.add(change(context, sheet.getCharacterId(), sheet, false));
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

    /** Checks a sheet for a new character before its token is saved. */
    public void checkNew(UUID sessionId, SheetInput input) {
        apply(new CharacterSheet(UUID.randomUUID(), sessionId), input, false);
    }

    /**
     * Gives a new character (whose token is about to be saved) its description and a sheet at full HP; nothing when it
     * has neither.
     *
     * @param input null for no sheet
     * @return the description, as kept
     */
    public String create(ParticipantPrincipal actor, UUID sessionId, UUID characterId, SheetInput input,
                         String description) {
        String kept = BoardValidation.description(description);
        if (input == null && kept.isEmpty()) {
            return kept;
        }
        CharacterSheet sheet = new CharacterSheet(characterId, sessionId);
        if (input != null) {
            apply(sheet, input, actor.isGm());
            remember(sheet, input);
        }
        sheet.setDescription(kept);
        sheets.save(sheet);
        return kept;
    }

    /** Sets the description of an imported character, giving it a sheet if it has none. */
    public void describe(UUID sessionId, UUID characterId, String description) {
        CharacterSheet sheet = sheets.findById(characterId)
                .orElseGet(() -> new CharacterSheet(characterId, sessionId));
        sheet.setDescription(BoardValidation.description(description));
        sheets.save(sheet);
    }

    /**
     * Matches the sheet file last put on every sheet of the campaign to its stats and hit locations again, after they
     * changed; returns every sheet, with the wounds and weapons on its tokens.
     */
    public List<Change> refreshSheets(UUID sessionId) {
        List<Change> changes = new ArrayList<>();
        Context context = context(sessionId); // read once for every sheet
        for (CharacterSheet sheet : sheets.findBySessionIdForUpdate(sessionId)) {
            rematch(sheet);
            sheets.save(sheet);
            changes.add(change(context, sheet.getCharacterId(), sheet, false));
        }
        return changes;
    }

    /** Refuses a sheet file with more entries of a kind, or longer names, than {@link #MAX_SHEET_ENTRIES} allows. */
    static void requireSize(SheetInput input) {
        entries("stats", input.stats());
        entries("skills", input.skills());
        entries("experience", input.experience());
        entries("held experience", input.heldExperience());
        if (input.hp() != null) {
            entries("hit locations", input.hp().locations());
            entries("armor points by location", input.hp().locationAp());
            name("hit location table", input.hp().table());
        }
        for (List<SheetInput.Gear> list : Arrays.asList(input.gear(), input.weapons())) {
            if (list == null) {
                continue;
            }
            if (list.size() > MAX_SHEET_ENTRIES) {
                throw Errors.badRequest("A sheet has at most %d pieces of gear and weapons".formatted(MAX_SHEET_ENTRIES));
            }
            for (SheetInput.Gear gear : list) {
                if (gear == null) {
                    continue;
                }
                name("gear", gear.name());
                name("damage", gear.damage());
                name("skill", gear.skill());
                entries("gear stats", gear.stats());
                entries("gear skills", gear.skills());
                if (gear.locationAp() != null && gear.locationAp().size() > MAX_SHEET_ENTRIES) {
                    throw Errors.badRequest("A piece of gear has at most %d locations".formatted(MAX_SHEET_ENTRIES));
                }
            }
        }
        if (input.description() != null && input.description().length() > MAX_SHEET_DESCRIPTION) {
            throw Errors.badRequest("A description has at most %d characters".formatted(MAX_SHEET_DESCRIPTION));
        }
    }

    /** As a token's description is kept (BoardValidation#description), with room for spaces trimmed off. */
    private static final int MAX_SHEET_DESCRIPTION = 4000;

    private static void entries(String what, Map<String, Integer> values) {
        if (values == null) {
            return;
        }
        if (values.size() > MAX_SHEET_ENTRIES) {
            throw Errors.badRequest("A sheet has at most %d %s".formatted(MAX_SHEET_ENTRIES, what));
        }
        values.keySet().forEach(key -> name(what, key));
    }

    private static void name(String what, String name) {
        if (name != null && name.length() > MAX_SHEET_NAME) {
            throw Errors.badRequest("A name in a sheet's %s has at most %d characters".formatted(what, MAX_SHEET_NAME));
        }
    }

    private static void remember(CharacterSheet sheet, SheetInput input) {
        sheet.setSource(JSON.writeValueAsString(new SheetInput(input.stats(), input.skills(), input.hp(),
                input.experience(), input.heldExperience(), input.gear(), input.weapons(), null)));
    }

    /**
     * Puts the stat values, max HP and armor points of the sheet's file on it again, so those the campaign had no stat
     * or hit location for then are used now, keeping current HP and stat modifiers. The skills, experience and gear
     * stay; gear and weapons from the file get their stat changes again.
     */
    private void rematch(CharacterSheet sheet) {
        if (sheet.getSource() == null) {
            return;
        }
        SheetInput source = JSON.readValue(sheet.getSource(), SheetInput.class);
        Map<String, Integer> skills = new LinkedHashMap<>();
        Map<String, Integer> experience = new HashMap<>();
        sheet.getSkills().forEach(s -> {
            skills.put(s.name(), s.value());
            experience.put(s.name(), s.experience());
        });
        apply(sheet, new SheetInput(source.stats(), skills, source.hp(), experience, null, null, null, null), false);

        Map<String, UUID> statIds = new HashMap<>();
        stats.findBySessionIdOrderBySortOrder(sheet.getSessionId())
                .forEach(s -> statIds.put(key(s.getAbbreviation()), s.getId()));
        Map<String, SheetInput.Gear> gear = byName(source.gear());
        Map<String, SheetInput.Gear> weapons = byName(source.weapons());
        for (Gear piece : sheet.getGear()) {
            SheetInput.Gear entry = (piece.isWeapon() ? weapons : gear).get(key(piece.getName()));
            if (entry != null) {
                CampaignGears.fromFile(List.of(entry), statIds, true, piece.isWeapon()).stream().findFirst()
                        .ifPresent(g -> piece.setEffects(g.effects()));
            }
        }
    }

    private static Map<String, SheetInput.Gear> byName(List<SheetInput.Gear> list) {
        Map<String, SheetInput.Gear> byName = new HashMap<>();
        listOf(list).stream().filter(g -> g != null && g.name() != null)
                .forEach(g -> byName.putIfAbsent(key(g.name()), g));
        return byName;
    }

    /**
     * Sends the sheets of every campaign whose derived values roll on the tables of the project again, after its
     * tables changed: their values, and the weapons their tokens show with those values filled in.
     */
    public List<Change> refreshForTables(UUID projectId) {
        List<Change> changes = new ArrayList<>();
        for (GameSession session : sessions.findByRulesContaining(projectId.toString())) {
            CampaignRules rules = session.getRules();
            if (rules.tablesProjectIds().contains(projectId) && !rules.derivedValues().isEmpty()) {
                Context context = context(session.getId());
                for (CharacterSheet sheet : sheets.findBySessionId(session.getId())) {
                    changes.add(change(context, sheet.getCharacterId(), sheet, false));
                }
            }
        }
        return changes;
    }

    /** Puts the wounds of every character in the campaign on its tokens again, e.g. after hit point settings changed. */
    public List<BoardEvent> refreshWounds(UUID sessionId) {
        Map<UUID, CharacterSheet> bySheet = sheets.findBySessionId(sessionId).stream()
                .collect(Collectors.toMap(CharacterSheet::getCharacterId, Function.identity()));
        Context context = context(sessionId);
        List<BoardEvent> events = new ArrayList<>();
        for (Token token : tokens.findBySessionId(sessionId)) {
            CharacterSheet sheet = bySheet.get(token.getCharacterId());
            BoardEvent event = setWounds(token, wounds(context, sheet), weapons(sheet));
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
        Context context = context(sessionId); // read once for every sheet
        for (CharacterSheet sheet : sheets.findBySessionIdForUpdate(sessionId)) {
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
                changes.add(change(context, sheet.getCharacterId(), sheet, false));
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
        boolean others = tokens.findByCharacterId(token.getCharacterId()).stream()
                .anyMatch(t -> !t.getId().equals(token.getId()));
        if (others) {
            return Optional.empty();
        }
        return sheets.findById(token.getCharacterId()).map(sheet -> {
            // Its collections are loaded lazily: read now and put back as plain lists once it is detached, they stay
            // with it after the deletion.
            List<StatValue> stats = new ArrayList<>(sheet.getStats());
            List<LocationHp> hp = new ArrayList<>(sheet.getLocations());
            List<Gear> gear = new ArrayList<>(sheet.getGear());
            entityManager.detach(sheet);
            sheet.setStats(stats);
            sheet.setLocations(hp);
            sheet.setGear(gear);
            return sheet;
        });
    }

    /**
     * Puts back a sheet deleted with its character's last token (see {@link #orphanedWithout}), as it was, unless the
     * character has one again.
     */
    public void restore(CharacterSheet sheet) {
        if (!sheets.existsById(sheet.getCharacterId())) {
            entityManager.persist(sheet); // its own id again: saving would take it for a sheet that is still there
        }
    }

    // ---- archive ----

    @Transactional(readOnly = true)
    public List<SheetEntry> archived(UUID sessionId) {
        Map<UUID, String> statNames = stats.findBySessionIdOrderBySortOrder(sessionId).stream()
                .collect(Collectors.toMap(CampaignStat::getId, CampaignStat::getAbbreviation));
        Tables campaignTables = tables(sessionId);
        Map<UUID, HitLocation> locationsById = locations.findBySessionIdOrderBySortOrder(sessionId).stream()
                .collect(Collectors.toMap(HitLocation::getId, Function.identity()));
        Map<UUID, String> tableNames = campaignTables.list().stream()
                .collect(Collectors.toMap(HitLocationTable::getId, HitLocationTable::getName));
        return sheets.findBySessionId(sessionId).stream()
                .sorted(Comparator.comparing(s -> s.getCharacterId().toString()))
                .map(s -> new SheetEntry(s.getCharacterId(),
                        s.getStats().stream().collect(Collectors.toMap(v -> statNames.get(v.getStatId()),
                                StatValue::getValue, (a, _) -> a, LinkedHashMap::new)),
                        s.getSkills().stream().collect(Collectors.toMap(SkillValue::name, SkillValue::value,
                                (a, _) -> a, LinkedHashMap::new)),
                        s.getTotalHpMax(), s.getTotalHpCurrent(),
                        s.getLocations().stream().map(l -> {
                            HitLocation location = locationsById.get(l.getLocationId());
                            HitLocationTable own = campaignTables.of(s);
                            String table = own != null && own.getId().equals(location.getTableId()) ? null
                                    : tableNames.get(location.getTableId());
                            return new LocationHpEntry(location.getName(), l.getMaxHp(), l.getCurrentHp(),
                                    location.getNumber(), l.getAp() == 0 ? null : l.getAp(), table);
                        }).toList(),
                        s.getSkills().stream().filter(v -> v.experience() > 0)
                                .collect(Collectors.toMap(SkillValue::name, SkillValue::experience,
                                        (a, _) -> a, LinkedHashMap::new)),
                        s.getSkills().stream().filter(v -> v.heldExperience() > 0)
                                .collect(Collectors.toMap(SkillValue::name, SkillValue::heldExperience,
                                        (a, _) -> a, LinkedHashMap::new)),
                        s.getStats().stream().filter(v -> v.getModifier() != 0)
                                .collect(Collectors.toMap(v -> statNames.get(v.getStatId()), StatValue::getModifier,
                                        (a, _) -> a, LinkedHashMap::new)),
                        s.getTotalAp() == 0 ? null : s.getTotalAp(),
                        gearEntries(s, false, statNames),
                        s.getHitLocationTableId() == null ? null : tableNames.get(s.getHitLocationTableId()),
                        gearEntries(s, true, statNames)))
                .toList();
    }

    /** The sheet's gear ({@code weapons} false) or weapons, as an archive writes them. */
    private static List<GearEntry> gearEntries(CharacterSheet sheet, boolean weapons, Map<UUID, String> statNames) {
        return sheet.getGear().stream().filter(g -> g.isWeapon() == weapons)
                .map(g -> gearEntry(CampaignGears.toFile(g.getName(), g.isActive(), g.getEffects(), statNames,
                        g.getWeapon())))
                .toList();
    }

    public static GearEntry gearEntry(SheetInput.Gear g) {
        return new GearEntry(g.name(), g.on(), g.ap(), g.locationAp().isEmpty() ? null : g.locationAp(), null,
                g.stats(), g.skills(), g.damage(), g.durability(), g.durabilityCurrent(), g.skill());
    }

    public static SheetInput.Gear gearInput(GearEntry g) {
        if (g == null) {
            return null;
        }
        if (g.locations() == null || g.locations().isEmpty() || g.ap() == null) {
            return new SheetInput.Gear(g.name(), g.on(), g.ap(), g.locationAp(), g.stats(), g.skills(), g.damage(),
                    g.durability(), g.durabilityCurrent(), g.skill());
        }
        Map<Integer, Integer> locationAp = new LinkedHashMap<>();
        g.locations().forEach(n -> locationAp.put(n, g.ap()));
        return new SheetInput.Gear(g.name(), g.on(), null, locationAp, g.stats(), g.skills(), g.damage(),
                g.durability(), g.durabilityCurrent(), g.skill());
    }

    /**
     * Restores an archived sheet for an imported character, then its current HP; also at the locations of other tables
     * than its own.
     */
    public void restore(UUID sessionId, UUID characterId, SheetEntry archived) {
        Map<String, Integer> hpLocations = new LinkedHashMap<>();
        Map<String, Integer> apLocations = new LinkedHashMap<>();
        List<LocationHpEntry> others = new ArrayList<>();
        listOf(archived.locations()).forEach(l -> {
            if (l.table() != null && !key(l.table()).equals(key(archived.table()))) {
                others.add(l);
                return;
            }
            hpLocations.put(l.fileKey(), l.max());
            if (l.ap() != null) {
                apLocations.put(l.fileKey(), l.ap());
            }
        });
        CharacterSheet sheet = new CharacterSheet(characterId, sessionId);
        SheetInput input = new SheetInput(archived.stats(), archived.skills(),
                new SheetInput.Hp(archived.totalMax(), hpLocations, archived.totalAp(), apLocations,
                        archived.table()),
                archived.experience(), archived.heldExperience(),
                listOf(archived.gear()).stream().map(CharacterSheets::gearInput).toList(),
                listOf(archived.weapons()).stream().map(CharacterSheets::gearInput).toList(), null);
        apply(sheet, input, true, archived.statModifiers());
        remember(sheet, input);
        if (sheet.getTotalHpMax() != null && archived.totalCurrent() != null) {
            sheet.setTotalHpCurrent(currentHp(archived.totalCurrent(), sheet.getTotalHpMax()));
        }
        Tables campaignTables = tables(sessionId);
        LocationKeys keys = campaignTables.keys(campaignTables.of(sheet));
        Map<UUID, Integer> currents = new HashMap<>();
        for (LocationHpEntry l : listOf(archived.locations())) {
            HitLocation location = others.contains(l) ? null : keys.find(l.fileKey());
            if (location != null) {
                currents.putIfAbsent(location.getId(), l.current());
            }
        }
        Set<UUID> had = sheet.getLocations().stream().map(LocationHp::getLocationId).collect(Collectors.toSet());
        for (LocationHpEntry l : others) {
            HitLocationTable table = campaignTables.named(l.table());
            HitLocation location = table == null ? null : campaignTables.keys(table).find(l.fileKey());
            if (location != null && valid(l.max()) && had.add(location.getId())) {
                LocationHp hp = new LocationHp(location.getId(), l.max(), currentHp(l.current(), l.max()));
                hp.setAp(valid(l.ap()) ? l.ap() : 0);
                sheet.getLocations().add(hp);
            }
        }
        for (LocationHp hp : sheet.getLocations()) {
            Integer current = currents.get(hp.getLocationId());
            if (current != null) {
                hp.setCurrentHp(currentHp(current, hp.getMaxHp()));
            }
        }
        sheets.save(sheet);
    }

    // ---- internals ----

    /**
     * The sheet of the token's character, locked until the change is saved, so another change of it waits rather than
     * one of the two being lost. The character's tokens are read again then: they were read before the lock, and the
     * change waited for may have changed their wounds, which this change writes anew.
     */
    private Optional<CharacterSheet> lockSheet(Token token) {
        Optional<CharacterSheet> sheet = sheets.findForUpdate(token.getCharacterId());
        tokens.findByCharacterId(token.getCharacterId()).forEach(entityManager::refresh);
        return sheet;
    }

    private Token accessible(ParticipantPrincipal actor, UUID sessionId, UUID tokenId) {
        Access.requireMember(actor, sessionId);
        Token token = tokenId == null ? null : tokens.findById(tokenId)
                .filter(t -> t.getSessionId().equals(sessionId)).orElse(null);
        if (token == null) {
            throw Errors.notFound("Token not found");
        }
        if (!actor.isGm() && !(token.getType() == TokenType.PC
                && actor.participantId().equals(token.getOwnerParticipantId()))) {
            throw Errors.forbidden("You can only see the sheets of the PCs you control");
        }
        return token;
    }

    /** The campaign's hit location tables in order, and the locations of each in order. */
    private record Tables(List<HitLocationTable> list, Map<UUID, List<HitLocation>> locations) {

        /** The table a sheet uses: the one it names, else the first; null when the campaign has none. */
        HitLocationTable of(CharacterSheet sheet) {
            UUID id = sheet == null ? null : sheet.getHitLocationTableId();
            return list.stream().filter(t -> t.getId().equals(id)).findFirst()
                    .orElse(list.isEmpty() ? null : list.getFirst());
        }

        /** The table with this name, ignoring case; null when there is none. */
        HitLocationTable named(String name) {
            return name == null ? null
                    : list.stream().filter(t -> key(t.getName()).equals(key(name))).findFirst().orElse(null);
        }

        List<HitLocation> locationsOf(HitLocationTable table) {
            return table == null ? List.of() : locations.getOrDefault(table.getId(), List.of());
        }

        LocationKeys keys(HitLocationTable table) {
            List<HitLocation> all = locationsOf(table);
            return new LocationKeys(
                    all.stream().collect(Collectors.toMap(HitLocation::getNumber, Function.identity())),
                    all.stream().collect(Collectors.toMap(l -> key(l.getName()), Function.identity(), (a, _) -> a)));
        }
    }

    private Tables tables(UUID sessionId) {
        Map<UUID, List<HitLocation>> byTable = new HashMap<>();
        for (HitLocation location : locations.findBySessionIdOrderBySortOrder(sessionId)) {
            byTable.computeIfAbsent(location.getTableId(), _ -> new ArrayList<>()).add(location);
        }
        return new Tables(tables.findBySessionIdOrderBySortOrder(sessionId), byTable);
    }

    /** A table's hit locations by number, and by name (ignoring case) for files from before they had numbers. */
    private record LocationKeys(Map<Integer, HitLocation> byNumber, Map<String, HitLocation> byName) {

        /**
         * The location a sheet's key refers to: a number, e.g. "3"; or, in a file from before locations had numbers, a
         * name. Null when the campaign has no such location.
         */
        HitLocation find(String fileKey) {
            String trimmed = fileKey == null ? "" : fileKey.trim();
            if (trimmed.matches("\\d{1,9}")) {
                return byNumber.get(Integer.parseInt(trimmed));
            }
            // TODO: remove matching hit locations by name once the files from before location numbers are converted.
            return byName.get(key(trimmed));
        }
    }

    private static int currentHp(int current, int max) {
        if (current < MIN_CURRENT_HP || current > max) {
            throw Errors.badRequest("The current HP must be from " + MIN_CURRENT_HP + " to " + max);
        }
        return current;
    }

    private static String key(String name) {
        return name == null ? "" : name.trim().toLowerCase(Locale.ROOT);
    }

    private static <T> List<T> listOf(List<T> list) {
        return list == null ? List.of() : list;
    }

    private static boolean valid(Integer value) {
        return value != null && value >= 0 && value <= MAX_VALUE;
    }

    /**
     * Puts the sheet file's values on a sheet, keeping current HP (capped at the new max). What cannot be used is left
     * out: names the campaign does not have, values that are missing or not from 0 to 999, and repeated names.
     * Experience is set for the skills the file gives it for (0 up), and is 0 for the others. Held experience is too,
     * when the GM gives it; otherwise the skills keep what they held. Stats keep their modifiers, unless
     * {@code modifiers} (by abbreviation) gives others, limited so the modified stat stays from 0 to the max value.
     */
    private void apply(CharacterSheet sheet, SheetInput input, boolean gm) {
        apply(sheet, input, gm, null);
    }

    private void apply(CharacterSheet sheet, SheetInput input, boolean gm, Map<String, Integer> modifiers) {
        if (input == null) {
            throw Errors.badRequest("The sheet is required");
        }
        requireSize(input);
        UUID sessionId = sheet.getSessionId();

        Map<String, CampaignStat> statsByKey = stats.findBySessionIdOrderBySortOrder(sessionId).stream()
                .collect(Collectors.toMap(s -> key(s.getAbbreviation()), Function.identity()));
        Map<UUID, Integer> oldModifiers = new HashMap<>();
        sheet.getStats().forEach(s -> oldModifiers.put(s.getStatId(), s.getModifier()));
        if (modifiers != null) {
            modifiers.forEach((abbreviation, modifier) -> {
                CampaignStat stat = statsByKey.get(key(abbreviation));
                if (stat != null && modifier != null) {
                    oldModifiers.put(stat.getId(), modifier);
                }
            });
        }
        Set<UUID> seenStats = new HashSet<>();
        List<StatValue> statValues = new ArrayList<>();
        if (input.stats() != null) {
            for (var e : input.stats().entrySet()) {
                CampaignStat stat = statsByKey.get(key(e.getKey()));
                if (stat != null && valid(e.getValue()) && seenStats.add(stat.getId())) {
                    int value = e.getValue();
                    int modifier = oldModifiers.getOrDefault(stat.getId(), 0);
                    modifier = Math.clamp(modifier, -value, MAX_VALUE - value);
                    statValues.add(new StatValue(stat.getId(), value, modifier));
                }
            }
        }

        Map<String, Integer> experience = new HashMap<>();
        if (input.experience() != null) {
            input.experience().forEach((name, value) -> {
                if (value != null && value >= 0) {
                    experience.putIfAbsent(key(name), value);
                }
            });
        }
        Map<String, Integer> held = new HashMap<>();
        if (gm && input.heldExperience() != null) {
            input.heldExperience().forEach((name, value) -> {
                if (value != null && value >= 0) {
                    held.putIfAbsent(key(name), value);
                }
            });
        } else {
            sheet.getSkills().forEach(s -> held.putIfAbsent(key(s.name()), s.heldExperience()));
        }
        List<SkillValue> skillValues = new ArrayList<>();
        if (input.skills() != null) {
            Set<String> names = new HashSet<>();
            for (var e : input.skills().entrySet()) {
                String name = e.getKey() == null ? "" : e.getKey().trim();
                if (skillValues.size() < MAX_SKILLS && !name.isEmpty() && name.length() <= MAX_SKILL_NAME
                        && valid(e.getValue()) && names.add(key(name))) {
                    skillValues.add(new SkillValue(name, e.getValue(), experience.getOrDefault(key(name), 0),
                            held.getOrDefault(key(name), 0)));
                }
            }
        }

        SheetInput.Hp hp = input.hp();
        Integer totalMax = hp != null && valid(hp.total()) ? hp.total() : null;
        Tables campaignTables = tables(sessionId);
        HitLocationTable named = hp == null ? null : campaignTables.named(hp.table());
        sheet.setHitLocationTableId(named == null ? null : named.getId());
        HitLocationTable table = campaignTables.of(sheet);
        LocationKeys locationKeys = campaignTables.keys(table);
        Set<UUID> tableLocations = campaignTables.locationsOf(table).stream().map(HitLocation::getId)
                .collect(Collectors.toSet());
        Map<UUID, Integer> oldCurrent = sheet.getLocations().stream()
                .collect(Collectors.toMap(LocationHp::getLocationId, LocationHp::getCurrentHp));
        Map<UUID, Integer> locationAp = new HashMap<>();
        if (hp != null && hp.locationAp() != null) {
            hp.locationAp().forEach((fileKey, ap) -> {
                HitLocation location = locationKeys.find(fileKey);
                if (location != null && valid(ap)) {
                    locationAp.putIfAbsent(location.getId(), ap);
                }
            });
        }
        List<LocationHp> locationValues = sheet.getLocations().stream()
                .filter(l -> !tableLocations.contains(l.getLocationId()))
                .collect(Collectors.toCollection(ArrayList::new));
        Set<UUID> seenLocations = new HashSet<>();
        if (hp != null && hp.locations() != null) {
            for (var e : hp.locations().entrySet()) {
                HitLocation location = locationKeys.find(e.getKey());
                if (location != null && valid(e.getValue()) && seenLocations.add(location.getId())) {
                    int max = e.getValue();
                    Integer current = oldCurrent.get(location.getId());
                    LocationHp value = new LocationHp(location.getId(), max,
                            current == null ? max : Math.min(current, max));
                    value.setAp(locationAp.getOrDefault(location.getId(), 0));
                    locationValues.add(value);
                }
            }
        }
        int totalAp = hp != null && valid(hp.ap()) ? hp.ap() : 0;

        List<Gear> gear = null;
        if (input.gear() != null || input.weapons() != null) {
            Map<String, UUID> statIds = new HashMap<>();
            statsByKey.forEach((k, stat) -> statIds.put(k, stat.getId()));
            List<Gear> pieces = new ArrayList<>(input.gear() == null
                    ? sheet.getGear().stream().filter(g -> !g.isWeapon()).toList()
                    : CampaignGears.fromFile(input.gear(), statIds, true).stream()
                            .map(g -> sheetGear(g, g.name(), null)).toList());
            if (input.weapons() == null) {
                pieces.addAll(sheet.getGear().stream().filter(Gear::isWeapon).toList());
            } else {
                Map<String, Gear> before = new HashMap<>();
                sheet.getGear().stream().filter(Gear::isWeapon).forEach(g -> before.putIfAbsent(key(g.getName()), g));
                CampaignGears.fromFile(input.weapons(), statIds, true, true)
                        .forEach(g -> pieces.add(sheetGear(g, g.name(), before.get(key(g.name())))));
            }
            Set<String> names = new HashSet<>();
            gear = pieces.stream().filter(g -> names.add(key(g.getName()))).limit(CampaignGears.MAX_GEAR).toList();
        }

        sheet.getStats().clear();
        sheet.getStats().addAll(statValues);
        sheet.setSkills(List.copyOf(skillValues));
        sheet.getLocations().clear();
        sheet.getLocations().addAll(locationValues);
        sheet.setTotalAp(totalAp);
        if (gear != null) {
            sheet.getGear().clear();
            sheet.getGear().addAll(gear);
        }
        Integer oldTotal = sheet.getTotalHpCurrent();
        sheet.setTotalHpMax(totalMax);
        sheet.setTotalHpCurrent(totalMax == null ? null : oldTotal == null ? totalMax : Math.min(oldTotal, totalMax));
    }

    private Change change(UUID sessionId, UUID characterId, CharacterSheet sheet) {
        return change(sessionId, characterId, sheet, false);
    }

    /** @param described whether the description changed, which every token of the character then shows */
    private Change change(UUID sessionId, UUID characterId, CharacterSheet sheet, boolean described) {
        return change(context(sessionId), characterId, sheet, described);
    }

    /**
     * As {@link #change(UUID, UUID, CharacterSheet, boolean)}, with the campaign's context read already: a change to
     * every sheet of a campaign reads it once.
     */
    private Change change(Context context, UUID characterId, CharacterSheet sheet, boolean described) {
        UUID sessionId = context.session().getId();
        List<TokenWound> wounds = wounds(context, sheet);
        List<TokenWeapon> weapons = weapons(sheet);
        List<BoardEvent> tokenEvents = new ArrayList<>();
        Set<UUID> owners = new HashSet<>();
        List<Token> characterTokens = tokens.findByCharacterId(characterId);
        for (Token token : characterTokens) {
            if (token.getType() == TokenType.PC && token.getOwnerParticipantId() != null) {
                owners.add(token.getOwnerParticipantId());
            }
            // A token loaded before the change still has the description it had then.
            token.setDescription(sheet.getDescription());
            BoardEvent event = setWounds(token, wounds, weapons);
            if (event == null && described) {
                event = BoardEvent.tokenUpdated(token.getMapId(), TokenDto.from(tokens.save(token)));
            }
            if (event != null) {
                tokenEvents.add(event);
            }
        }
        return new Change(sessionId, BoardEvent.sheetChanged(dto(characterId, characterTokens, sheet, true)),
                BoardEvent.sheetChanged(dto(characterId, characterTokens, sheet, false)), owners, tokenEvents);
    }

    private BoardEvent setWounds(Token token, List<TokenWound> wounds, List<TokenWeapon> weapons) {
        if (token.getWounds().equals(wounds) && token.getWeapons().equals(weapons)) {
            return null;
        }
        token.getWounds().clear();
        token.getWounds().addAll(wounds);
        token.getWeapons().clear();
        token.getWeapons().addAll(weapons);
        return BoardEvent.tokenUpdated(token.getMapId(), TokenDto.from(tokens.save(token)));
    }

    /** The weapons a character's sheet has on, for a new token of it. */
    @Transactional(readOnly = true)
    public List<TokenWeapon> weapons(UUID characterId) {
        return weapons(sheets.findById(characterId).orElse(null));
    }

    /**
     * The weapons on a sheet that are on, in its order. Their names and damage have the sheet's derived values filled
     * in for {@code {name}} references (see {@link DerivedValues#fillIn}), as the sheet shows them; a name is cut to
     * what a token's weapon can keep.
     */
    private List<TokenWeapon> weapons(CharacterSheet sheet) {
        if (sheet == null) {
            return List.of();
        }
        List<CharacterSheet.Gear> on = sheet.getGear().stream().filter(g -> g.isWeapon() && g.isActive()).toList();
        boolean referenced = on.stream().anyMatch(g -> DerivedValues.hasReference(g.getName())
                || g.getWeapon() != null && DerivedValues.hasReference(g.getWeapon().damage()));
        if (!referenced) {
            return on.stream().map(g -> new TokenWeapon(g.getName(), g.getWeapon())).toList();
        }
        List<CharacterSheetDto.Value> values = derivedValues(sessions.findById(sheet.getSessionId()).orElseThrow()
                .getRules(), stats.findBySessionIdOrderBySortOrder(sheet.getSessionId()), sheet);
        return on.stream().map(g -> {
            String name = DerivedValues.fillIn(g.getName(), values);
            WeaponStats weapon = g.getWeapon();
            if (weapon != null) {
                weapon = new WeaponStats(DerivedValues.fillIn(weapon.damage(), values), weapon.skill(),
                        weapon.durabilityMax(), weapon.durability());
            }
            return new TokenWeapon(name.length() > MAX_TOKEN_WEAPON_NAME
                    ? name.substring(0, MAX_TOKEN_WEAPON_NAME) : name, weapon);
        }).toList();
    }

    private record Context(GameSession session, Tables tables) {
    }

    private Context context(UUID sessionId) {
        GameSession session = sessions.findById(sessionId).orElseThrow(() -> Errors.notFound("Session not found"));
        return new Context(session, tables(sessionId));
    }

    /** The hurt locations (and Total HP) of a sheet, in its table's order; none while HP are not tracked. */
    private static List<TokenWound> wounds(Context context, CharacterSheet sheet) {
        List<TokenWound> wounds = new ArrayList<>();
        CampaignRules rules = context.session().getRules();
        if (sheet == null || !rules.hitPointsEnabled()) {
            return wounds;
        }
        if (rules.totalHpUsed() && sheet.getTotalHpMax() != null
                && sheet.getTotalHpCurrent() < sheet.getTotalHpMax()) {
            wounds.add(new TokenWound(TOTAL_HP, sheet.getTotalHpCurrent(), sheet.getTotalHpMax()));
        }
        if (rules.hitLocationsUsed()) {
            Map<UUID, LocationHp> hp = sheet.getLocations().stream()
                    .collect(Collectors.toMap(LocationHp::getLocationId, Function.identity()));
            for (HitLocation location : context.tables().locationsOf(context.tables().of(sheet))) {
                LocationHp l = hp.get(location.getId());
                if (l != null && l.getCurrentHp() < l.getMaxHp()) {
                    wounds.add(new TokenWound(location.getName(), l.getCurrentHp(), l.getMaxHp()));
                }
            }
        }
        return wounds;
    }

    private CharacterSheetDto dto(UUID characterId, CharacterSheet sheet, boolean gm) {
        return dto(characterId, tokens.findByCharacterId(characterId), sheet, gm);
    }

    /**
     * The sheet of a character with these tokens as the GM ({@code gm}) or a player sees it: only the GM gets the held
     * experience.
     */
    private CharacterSheetDto dto(UUID characterId, List<Token> characterTokens, CharacterSheet sheet, boolean gm) {
        List<UUID> tokenIds = characterTokens.stream().map(Token::getId).toList();
        if (sheet == null) {
            return CharacterSheetDto.empty(characterId, tokenIds);
        }
        UUID sessionId = sheet.getSessionId();
        Map<UUID, Integer> statOrder = new HashMap<>();
        List<CampaignStat> campaignStats = stats.findBySessionIdOrderBySortOrder(sessionId);
        campaignStats.forEach(s -> statOrder.put(s.getId(), s.getSortOrder()));
        Tables campaignTables = tables(sessionId);
        HitLocationTable table = campaignTables.of(sheet);
        Map<UUID, Integer> locationOrder = new HashMap<>();
        campaignTables.locationsOf(table).forEach(l -> locationOrder.put(l.getId(), l.getSortOrder()));
        return new CharacterSheetDto(characterId, tokenIds,
                sheet.getStats().stream()
                        .sorted(Comparator.comparing(v -> statOrder.getOrDefault(v.getStatId(), 0)))
                        .map(v -> new CharacterSheetDto.StatValue(v.getStatId(), v.getValue(), v.getModifier()))
                        .toList(),
                sheet.getSkills().stream()
                        .map(s -> new CharacterSheetDto.Skill(s.name(), s.value(), s.experience(),
                                gm && s.heldExperience() > 0 ? s.heldExperience() : null)).toList(),
                sheet.getTotalHpMax() == null ? null
                        : new CharacterSheetDto.Hp(sheet.getTotalHpMax(), Objects.requireNonNull(sheet.getTotalHpCurrent())),
                sheet.getLocations().stream()
                        .filter(l -> locationOrder.containsKey(l.getLocationId()))
                        .sorted(Comparator.comparing(l -> locationOrder.get(l.getLocationId())))
                        .map(l -> new CharacterSheetDto.LocationHp(l.getLocationId(), l.getMaxHp(), l.getCurrentHp(),
                                l.getAp()))
                        .toList(),
                sheet.getTotalAp(),
                sheet.getGear().stream().map(GearDto::from).toList(),
                table == null ? null : table.getId(), sheet.getDescription(),
                derivedValues(sessions.findById(sessionId).orElseThrow().getRules(), campaignStats, sheet));
    }

    /** The campaign's derived values for the sheet, rolling on its tables project when a formula asks. */
    private List<CharacterSheetDto.Value> derivedValues(CampaignRules rules, List<CampaignStat> campaignStats,
                                                         CharacterSheet sheet) {
        List<UUID> projects = rules.tablesProjectIds();
        return DerivedValues.of(rules.derivedValues(), campaignStats, sheet, () -> {
            if (projects.isEmpty()) {
                throw new IllegalArgumentException("The campaign has no tables project");
            }
            return generator.tablesOf(projects);
        });
    }
}
