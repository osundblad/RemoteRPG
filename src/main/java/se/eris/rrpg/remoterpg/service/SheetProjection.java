package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.CharacterSheet.LocationHp;
import se.eris.rrpg.remoterpg.domain.HitLocation;
import se.eris.rrpg.remoterpg.domain.HitLocationTable;
import se.eris.rrpg.remoterpg.domain.SheetGear;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TokenWeapon;
import se.eris.rrpg.remoterpg.domain.TokenWound;
import se.eris.rrpg.remoterpg.domain.WeaponStats;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.ResourceDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.stream.Collectors;

/**
 * What a character sheet looks like to the GM and to players, and what it puts on the character's tokens: the wounds
 * everybody may know of, and the weapons it has on. Turns a changed sheet into the events that tell the clients.
 */
@Component
public class SheetProjection {

    /** The longest name a token's copy of a weapon keeps (its column). */
    private static final int MAX_TOKEN_WEAPON_NAME = 40;
    /** The name Total HP goes by among a token's wounds. */
    public static final String TOTAL_HP = "Total HP";

    private final TokenRepository tokens;
    private final GeneratorRolls generator;
    /** The campaign's tokens, and their characters' descriptions. */
    private final TokenCache tokenCache;

    private final TableProjectChanges changes;
    /** Tells whether the campaign's players wait for what this thread waits for. */
    private final CampaignOrder order;
    private final KeptDerivedValues kept;

    public SheetProjection(TokenRepository tokens, GeneratorRolls generator, TokenCache tokenCache,
                           TableProjectChanges changes, CampaignOrder order, Processors processors) {
        this.kept = new KeptDerivedValues(processors);
        this.order = order;
        this.changes = changes;
        this.tokenCache = tokenCache;
        this.tokens = tokens;
        this.generator = generator;
    }

    /**
     * The events of a changed sheet: as the GM and the controlling players see it, and its tokens with the wounds,
     * weapons and (when {@code described}, as it changed) description it gives them, saved.
     */
    CharacterSheets.@NonNull Change change(SheetCampaign campaign, UUID characterId, CharacterSheet sheet,
                                           boolean described) {
        return change(campaign, characterId, sheet, described,
                tokens.findByCharacterId(campaign.session().getId(), characterId));
    }

    /** As {@link #change(SheetCampaign, UUID, CharacterSheet, boolean)}, for many sheets: {@link #changeAll}. */
    private CharacterSheets.@NonNull Change change(SheetCampaign campaign, UUID characterId, CharacterSheet sheet,
                                                   boolean described, List<Token> characterTokens) {
        UUID sessionId = campaign.session().getId();
        // Worked out once, for the weapons on the tokens and both views of the sheet.
        List<CharacterSheetDto.Value> values = derivedValues(campaign, sheet);
        List<TokenWound> wounds = wounds(campaign, sheet);
        List<TokenWeapon> weapons = weapons(sheet, () -> values, true);
        List<BoardEvent> tokenEvents = new ArrayList<>();
        Set<UUID> owners = new HashSet<>();
        for (Token token : characterTokens) {
            if (token.getType() == TokenType.PC && token.getOwnerParticipantId() != null) {
                owners.add(token.getOwnerParticipantId());
            }
            // The description as this change leaves it, for the events (the cache has it once this commits).
            token.setDescription(sheet.getDescription());
            BoardEvent event = setWounds(token, wounds, weapons);
            if (event == null && (described || sharedChanged(token))) {
                event = BoardEvent.tokenUpdated(token.getMapId(), tokenCache.dto(tokens.save(token)));
            }
            if (event != null) {
                tokenEvents.add(event);
            }
        }
        List<UUID> tokenIds = tokenIds(characterTokens);
        boolean pc = isPc(characterTokens);
        return new CharacterSheets.Change(sessionId,
                BoardEvent.sheetChanged(dto(campaign, characterId, tokenIds, sheet, true, values, pc)),
                BoardEvent.sheetChanged(dto(campaign, characterId, tokenIds, sheet, false, values, pc)), owners,
                tokenEvents);
    }

    /**
     * The events of many changed sheets, in their order, as {@link #change(SheetCampaign, UUID, CharacterSheet,
     * boolean)} gives those of one, none of them with a new description. The campaign's tokens are gone through once.
     */
    @NonNull List<CharacterSheets.Change> changeAll(SheetCampaign campaign, List<CharacterSheet> sheets) {
        if (sheets.isEmpty()) {
            return List.of();
        }
        Map<UUID, List<Token>> byCharacter = tokens.findBySessionId(campaign.session().getId()).stream()
                .collect(Collectors.groupingBy(Token::getCharacterId));
        return sheets.stream().map(sheet -> change(campaign, sheet.getCharacterId(), sheet, false,
                byCharacter.getOrDefault(sheet.getCharacterId(), List.of()))).toList();
    }

    /**
     * Whether the resources everybody sees of a PC token's character are not as last committed: everybody gets the
     * token again then.
     */
    private boolean sharedChanged(Token token) {
        if (token.getType() != TokenType.PC) {
            return false;
        }
        List<ResourceDto> before = tokenCache.committedOnMap(token.getSessionId(), token.getMapId()).stream()
                .filter(t -> t.id().equals(token.getId())).findFirst().map(TokenDto::resources).orElse(List.of());
        return !before.equals(tokenCache.dto(token).resources());
    }

    /** Whether a character with these tokens is a PC: it has a PC token. */
    static boolean isPc(List<Token> characterTokens) {
        return characterTokens.stream().anyMatch(t -> t.getType() == TokenType.PC);
    }

    /**
     * Puts the wounds and weapons on the token, saved; the event when they changed, else null.
     *
     * @param weapons null to keep the token's weapons (see {@link #tokenWeapons})
     */
    @Nullable BoardEvent setWounds(Token token, List<TokenWound> wounds, @Nullable List<TokenWeapon> weapons) {
        List<TokenWeapon> put = weapons == null ? List.copyOf(token.getWeapons()) : weapons;
        if (token.getWounds().equals(wounds) && token.getWeapons().equals(put)) {
            return null;
        }
        token.getWounds().clear();
        token.getWounds().addAll(wounds);
        token.getWeapons().clear();
        token.getWeapons().addAll(put);
        return BoardEvent.tokenUpdated(token.getMapId(), tokenCache.dto(tokens.save(token)));
    }

    /**
     * The weapons on a sheet that are on, in its order. Their names and damage have the sheet's derived values filled
     * in for {@code {name}} references (see {@link DerivedValues#fillIn}), as the sheet shows them; a name is cut to
     * what a token's weapon can keep.
     */
    List<TokenWeapon> weapons(SheetCampaign campaign, CharacterSheet sheet) {
        return weapons(sheet, () -> derivedValues(campaign, sheet), false);
    }

    /**
     * The weapons to put on the sheet's tokens, as {@link #weapons(SheetCampaign, CharacterSheet)} gives them; null
     * when a value one of them refers to was not worked out as the command's time was up ({@link
     * DerivedValues#NOT_IN_TIME}) or the campaign's tables are too large together, so that the tokens keep the weapons
     * they show rather than the reference as written, until the sheets are worked out again.
     */
    List<TokenWeapon> tokenWeapons(SheetCampaign campaign, CharacterSheet sheet) {
        return weapons(sheet, () -> derivedValues(campaign, sheet), true);
    }

    /**
     * The weapons that are on, as {@link #weapons(SheetCampaign, CharacterSheet)} gives them; the sheet's derived
     * values are asked of {@code derived} only when a weapon refers to one. With {@code forTokens}, null as
     * {@link #tokenWeapons} gives it.
     */
    private static List<TokenWeapon> weapons(@Nullable CharacterSheet sheet,
                                             Supplier<List<CharacterSheetDto.Value>> derived, boolean forTokens) {
        if (sheet == null) {
            return List.of();
        }
        List<SheetGear> on = sheet.getGear().stream().filter(g -> g.hasWeaponStats() && g.active()).toList();
        boolean referenced = on.stream().anyMatch(g -> DerivedValues.hasReference(g.name())
                || g.weapon() != null && DerivedValues.hasReference(g.weapon().damage()));
        if (!referenced) {
            return on.stream().map(g -> new TokenWeapon(g.name(), g.weapon())).toList();
        }
        List<CharacterSheetDto.Value> values = derived.get();
        if (forTokens && on.stream().anyMatch(g -> DerivedValues.refersToNotWorkedOut(g.name(), values)
                || g.weapon() != null && DerivedValues.refersToNotWorkedOut(g.weapon().damage(), values))) {
            return null;
        }
        return on.stream().map(g -> {
            String name = DerivedValues.fillIn(g.name(), values);
            WeaponStats weapon = g.weapon();
            if (weapon != null) {
                String damage = RollSize.cut(DerivedValues.fillIn(weapon.damage(), values),
                        DerivedValues.MAX_FILLED_IN);
                weapon = new WeaponStats(damage, weapon.skill(),
                        weapon.durabilityMax(), weapon.durability(), weapon.type());
            }
            return new TokenWeapon(name.length() > MAX_TOKEN_WEAPON_NAME
                    ? name.substring(0, MAX_TOKEN_WEAPON_NAME) : name, weapon);
        }).toList();
    }

    /** The hurt locations (and Total HP) of a sheet, in its table's order; none while HP are not tracked. */
    static List<TokenWound> wounds(SheetCampaign campaign, @Nullable CharacterSheet sheet) {
        List<TokenWound> wounds = new ArrayList<>();
        CampaignRules rules = campaign.rules();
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
            for (HitLocation location : campaign.tables().locationsOf(campaign.tables().of(sheet))) {
                LocationHp l = hp.get(location.getId());
                if (l != null && l.getCurrentHp() < l.getMaxHp()) {
                    wounds.add(new TokenWound(location.getName(), l.getCurrentHp(), l.getMaxHp()));
                }
            }
        }
        return wounds;
    }

    /** The sheet of a character as the GM ({@code gm}) or a player sees it; see the other {@code dto}. */
    CharacterSheetDto dto(SheetCampaign campaign, UUID characterId, CharacterSheet sheet, boolean gm) {
        List<Token> characterTokens = tokens.findByCharacterId(campaign.session().getId(), characterId);
        return dto(campaign, characterId, tokenIds(characterTokens), sheet, gm, isPc(characterTokens));
    }

    private static @NonNull List<UUID> tokenIds(List<Token> characterTokens) {
        return characterTokens.stream().map(Token::getId).toList();
    }

    /**
     * The sheet of a character with these tokens as the GM ({@code gm}) or a player sees it: only the GM gets the held
     * experience. A PC ({@code pc}) has the resources for PCs too.
     */
    CharacterSheetDto dto(SheetCampaign campaign, UUID characterId, List<UUID> tokenIds, @Nullable CharacterSheet sheet,
                          boolean gm, boolean pc) {
        return dto(campaign, characterId, tokenIds, sheet, gm,
                sheet == null ? List.of() : derivedValues(campaign, sheet), pc);
    }

    /**
     * The sheet as {@link #dto(SheetCampaign, UUID, List, CharacterSheet, boolean, boolean)} gives it, with the
     * derived values {@code values}.
     */
    private static CharacterSheetDto dto(SheetCampaign campaign, UUID characterId, List<UUID> tokenIds,
                                         CharacterSheet sheet, boolean gm, List<CharacterSheetDto.Value> values,
                                         boolean pc) {
        List<ResourceDto> resources = SheetResources.of(campaign.rules(), campaign.stats(), sheet, pc);
        if (sheet == null) {
            return CharacterSheetDto.empty(characterId, tokenIds, resources);
        }
        Map<UUID, Integer> statOrder = new HashMap<>();
        List<CampaignStat> campaignStats = campaign.stats();
        campaignStats.forEach(s -> statOrder.put(s.getId(), s.getSortOrder()));
        SheetCampaign.Tables campaignTables = campaign.tables();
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
                table == null ? null : table.getId(), sheet.getDescription(), values, sheet.getData().fields(),
                resources);
    }

    /**
     * The campaign's derived values for the sheet, rolling on its tables project when a formula asks, within the time
     * that every sheet worked out against {@code campaign} shares. Those that roll tables are kept for the next who
     * asks, and worked out a few at a time ({@link KeptDerivedValues}): when no place comes in time, the values that
     * roll have the problem {@link DerivedValues#NOT_IN_TIME}, as when the time limit is up.
     */
    List<CharacterSheetDto.Value> derivedValues(SheetCampaign campaign, CharacterSheet sheet) {
        CampaignRules rules = campaign.rules();
        if (!DerivedValues.rollTables(rules.derivedValues())) {
            return workedOut(campaign, sheet, () -> {
                throw new IllegalStateException("No formula rolls a table");
            });
        }
        List<UUID> projects = rules.tablesProjectIds();
        KeptDerivedValues.Key key = KeptDerivedValues.Key.of(rules.derivedValues(),
                DerivedValues.variables(campaign.stats(), rules.fields(), sheet).own(), projects,
                campaign.derivedChanges(() -> projects.stream().map(changes::of).toList()));
        return campaign.workedOnce(key, () -> keptOrWorkedOut(campaign, sheet, projects, key));
    }

    /** Whether what was worked out against {@code before} is of no use now (see {@link SheetCampaign#outdates}). */
    boolean outdated(SheetCampaign now, @Nullable SheetCampaign before, @Nullable UUID project) {
        return now.outdates(before, project, changes::of);
    }

    private List<CharacterSheetDto.Value> keptOrWorkedOut(SheetCampaign campaign, CharacterSheet sheet,
                                                          List<UUID> projects, KeptDerivedValues.Key key) {
        try {
            generator.requireRollable(projects); // also when they are kept: the limit may be another by now
        } catch (TablesTooLargeException e) {
            return workedOut(campaign, sheet, () -> {
                throw e;
            });
        }
        Duration most = order.hasTurn() ? ParsedTables.LONGEST_WAIT_WITH_TURN : ParsedTables.LONGEST_WAIT;
        // Once the time is up nothing more is rolled, so a place is not asked for: what is kept is given
        List<CharacterSheetDto.Value> values = campaign.derivedBudget().exhausted() ? kept.find(key, campaign.asker())
                : campaign.waiting(most, (left, wait) -> kept.of(key, campaign.asker(), left, wait,
                        () -> withTables(campaign, sheet, projects)));
        return values != null ? values : workedOut(campaign, sheet, () -> {
            throw new IllegalArgumentException(DerivedValues.NOT_IN_TIME);
        });
    }

    private KeptDerivedValues.Worked withTables(SheetCampaign campaign, CharacterSheet sheet, List<UUID> projects) {
        AtomicBoolean unread = new AtomicBoolean();
        Supplier<List<Table>> tables = campaign.derivedTables(() -> {
            if (projects.isEmpty()) {
                throw new IllegalArgumentException("The campaign has no tables project");
            }
            return generator.tablesOf(projects, campaign.asker());
        });
        List<CharacterSheetDto.Value> values = workedOut(campaign, sheet, () -> {
            try {
                return tables.get();
            } catch (RuntimeException e) {
                unread.set(true); // it may go well the next time
                throw e;
            }
        });
        return new KeptDerivedValues.Worked(values, !unread.get() && !campaign.derivedBudget().exhausted());
    }

    private static List<CharacterSheetDto.Value> workedOut(SheetCampaign campaign, CharacterSheet sheet,
                                                           Supplier<List<Table>> tables) {
        return DerivedValues.of(campaign.rules().derivedValues(), campaign.stats(), campaign.rules().fields(), sheet,
                tables, campaign.derivedBudget());
    }
}
