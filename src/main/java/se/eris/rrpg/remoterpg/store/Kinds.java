package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.CampaignCreature;
import se.eris.rrpg.remoterpg.domain.CampaignGear;
import se.eris.rrpg.remoterpg.domain.CampaignSkill;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.CampaignState;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.FogState;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.GameTime;
import se.eris.rrpg.remoterpg.domain.Clock;
import se.eris.rrpg.remoterpg.domain.ClockKind;
import se.eris.rrpg.remoterpg.domain.Handout;
import se.eris.rrpg.remoterpg.domain.HitLocation;
import se.eris.rrpg.remoterpg.domain.HitLocationTable;
import se.eris.rrpg.remoterpg.domain.MapFloor;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.MapRules;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenState;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TokenWeapon;
import se.eris.rrpg.remoterpg.domain.TokenWound;
import se.eris.rrpg.remoterpg.domain.TravelMap;
import se.eris.rrpg.remoterpg.domain.TravelParty;
import se.eris.rrpg.remoterpg.domain.TravelPartyKind;
import se.eris.rrpg.remoterpg.domain.TravelPicture;
import se.eris.rrpg.remoterpg.domain.TravelSite;
import se.eris.rrpg.remoterpg.domain.TravelSiteType;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.domain.WallCap;
import se.eris.rrpg.remoterpg.domain.WallThickness;
import se.eris.rrpg.remoterpg.dto.CreatureSource;
import se.eris.rrpg.remoterpg.dto.HitLocationDto.Box;
import se.eris.rrpg.remoterpg.store.Kind.Policy;
import se.eris.rrpg.remoterpg.store.Rows.CampaignCreatureRow;
import se.eris.rrpg.remoterpg.store.Rows.CampaignGearRow;
import se.eris.rrpg.remoterpg.store.Rows.CampaignSkillRow;
import se.eris.rrpg.remoterpg.store.Rows.CampaignStatRow;
import se.eris.rrpg.remoterpg.store.Rows.CampaignStateRow;
import se.eris.rrpg.remoterpg.store.Rows.CharacterLocationHpRow;
import se.eris.rrpg.remoterpg.store.Rows.CharacterSheetRow;
import se.eris.rrpg.remoterpg.store.Rows.CharacterStatRow;
import se.eris.rrpg.remoterpg.store.Rows.FogStateRow;
import se.eris.rrpg.remoterpg.store.Rows.GameMapRow;
import se.eris.rrpg.remoterpg.store.Rows.GameSessionRow;
import se.eris.rrpg.remoterpg.store.Rows.HandoutPlayerRow;
import se.eris.rrpg.remoterpg.store.Rows.ClockRow;
import se.eris.rrpg.remoterpg.store.Rows.HandoutRow;
import se.eris.rrpg.remoterpg.store.Rows.HitLocationRow;
import se.eris.rrpg.remoterpg.store.Rows.HitLocationTableRow;
import se.eris.rrpg.remoterpg.store.Rows.MapFloorRow;
import se.eris.rrpg.remoterpg.store.Rows.MapObjectRow;
import se.eris.rrpg.remoterpg.store.Rows.NoteRow;
import se.eris.rrpg.remoterpg.store.Rows.ParticipantRow;
import se.eris.rrpg.remoterpg.store.Rows.StrokeRow;
import se.eris.rrpg.remoterpg.store.Rows.TokenRow;
import se.eris.rrpg.remoterpg.store.Rows.TokenStateRow;
import se.eris.rrpg.remoterpg.store.Rows.TokenWeaponRow;
import se.eris.rrpg.remoterpg.store.Rows.TokenWoundRow;
import se.eris.rrpg.remoterpg.store.Rows.TravelMapRow;
import se.eris.rrpg.remoterpg.store.Rows.TravelPartyMemberRow;
import se.eris.rrpg.remoterpg.store.Rows.TravelPartyRow;
import se.eris.rrpg.remoterpg.store.Rows.TravelSiteRow;
import se.eris.rrpg.remoterpg.store.Rows.WallRow;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;
import java.util.stream.IntStream;

/**
 * The kinds of the play state, in the order their rows are inserted (a thing before what points at it; deleted the
 * other way round), and how each entity becomes its rows and back. Timestamps are kept to the microsecond, as the
 * database keeps them, so what is kept is what a load would read.
 */
public final class Kinds {

    private Kinds() {
    }

    public static final Kind<GameSession> GAME_SESSION = new Kind<>("campaign", GameSession.class,
            RowTable.of("game_session", GameSessionRow.class, "id"), List.of(), Policy.STRUCTURE, "id", "id",
            GameSession::getId, GameSession::getId, GameSession::getId,
            s -> Stored.of(new GameSessionRow(s.getId(), s.getName(), s.getJoinCode(),
                    JsonColumn.RULES.write(s.getRules()), JsonColumn.LAYOUT.write(s.getSheetLayout()),
                    JsonColumn.LAYOUT.write(s.getSheetPanelLayout()), micros(s.getCreatedAt()),
                    s.getOwnerUserId(), JsonColumn.GAME_TIME.write(s.getTime()), micros(s.getTrashedAt()),
                    s.isTrashedByAdmin(), s.getOfferedToUserId(), micros(s.getOwnerLeftAt()))),
            stored -> {
                GameSessionRow row = (GameSessionRow) stored.row();
                GameSession s = new GameSession();
                s.setId(row.id());
                s.setName(row.name());
                s.setJoinCode(row.joinCode());
                s.setRules(JsonColumn.RULES.read(row.rules()));
                s.setSheetLayout(JsonColumn.LAYOUT.read(row.sheetLayout()));
                s.setSheetPanelLayout(JsonColumn.LAYOUT.read(row.sheetPanelLayout()));
                s.setCreatedAt(row.createdAt());
                s.setOwnerUserId(row.ownerUserId());
                s.setTime(JsonColumn.GAME_TIME.read(row.gameTime()));
                s.setTrashedAt(row.trashedAt());
                s.setTrashedByAdmin(row.trashedByAdmin());
                s.setOfferedToUserId(row.offeredToUserId());
                s.setOwnerLeftAt(row.ownerLeftAt());
                return s;
            },
            // Play moves the time on; the rest of the game time is settings (whether the players see it, say). The GM
            // pauses the players also while the database is away
            row -> {
                GameSessionRow s = (GameSessionRow) row;
                GameTime time = JsonColumn.GAME_TIME.read(s.gameTime());
                return List.of(new GameSessionRow(s.id(), s.name(), s.joinCode(), null, s.sheetLayout(),
                        s.sheetPanelLayout(), s.createdAt(), s.ownerUserId(), null, s.trashedAt(), s.trashedByAdmin(),
                        s.offeredToUserId(), s.ownerLeftAt()),
                        JsonColumn.RULES.read(s.rules()).withPlayersFrozen(false),
                        time == null ? GameTime.DEFAULT : time.withNow(null).withoutWaiting());
            },
            row -> JsonColumn.RULES.read(((GameSessionRow) row).rules()).playersFrozen());

    public static final Kind<Participant> PARTICIPANT = new Kind<>("participant", Participant.class,
            RowTable.of("participant", ParticipantRow.class, "id"), List.of(), Policy.IMMEDIATE, "session_id",
            "session_id", Participant::getId, Participant::getSessionId, Participant::getSessionId,
            p -> Stored.of(new ParticipantRow(p.getId(), p.getSessionId(), p.getDisplayName(), name(p.getRole()),
                    p.getRejoinKeyHash(), micros(p.getCreatedAt()), p.getUserId(), micros(p.getArchivedAt()))),
            stored -> {
                ParticipantRow row = (ParticipantRow) stored.row();
                Participant p = new Participant();
                p.setId(row.id());
                p.setSessionId(row.sessionId());
                p.setDisplayName(row.displayName());
                p.setRole(row.role() == null ? null : Role.valueOf(row.role()));
                p.setRejoinKeyHash(row.rejoinKeyHash());
                p.setCreatedAt(row.createdAt());
                p.setUserId(row.userId());
                p.setArchivedAt(row.archivedAt());
                return p;
            });

    /** A map, with its turn and its fight, which play changes: only they, and whether the players see it, may wait. */
    public static final Kind<GameMap> GAME_MAP = new Kind<>("map", GameMap.class,
            RowTable.of("game_map", GameMapRow.class, "id"), List.of(), Policy.STRUCTURE, "session_id", "session_id",
            GameMap::getId, GameMap::getSessionId, GameMap::getSessionId,
            m -> Stored.of(new GameMapRow(m.getId(), m.getSessionId(), m.getName(), m.getMapImageId(),
                    m.getWorldWidth(), m.getWorldHeight(), m.getOriginX(), m.getOriginY(), m.getTurn(),
                    m.isRevealed(), m.getSortOrder(), JsonColumn.MAP_RULES.write(MapRules.of(m)),
                    micros(m.getCreatedAt()), JsonColumn.COMBAT.write(m.getCombat()))),
            stored -> {
                GameMapRow row = (GameMapRow) stored.row();
                GameMap m = new GameMap();
                m.setId(row.id());
                m.setSessionId(row.sessionId());
                m.setName(row.name());
                m.setMapImageId(row.mapImageId());
                m.setWorldWidth(row.worldWidth());
                m.setWorldHeight(row.worldHeight());
                m.setOriginX(row.originX());
                m.setOriginY(row.originY());
                m.setTurn(row.turn());
                m.setRevealed(row.revealed());
                m.setSortOrder(row.sortOrder());
                JsonColumn.MAP_RULES.read(row.rules()).applyTo(m);
                m.setCreatedAt(row.createdAt());
                m.setCombat(JsonColumn.COMBAT.read(row.combat()));
                return m;
            },
            row -> {
                GameMapRow m = (GameMapRow) row;
                return List.of(new GameMapRow(m.id(), m.sessionId(), m.name(), m.mapImageId(), m.worldWidth(),
                        m.worldHeight(), m.originX(), m.originY(), 0, false, m.sortOrder(), null, m.createdAt(), null),
                        JsonColumn.MAP_RULES.read(m.rules()).withoutTurns());
            },
            row -> ((GameMapRow) row).revealed());

    public static final Kind<CampaignState> CAMPAIGN_STATE = new Kind<>("state", CampaignState.class,
            RowTable.of("campaign_state", CampaignStateRow.class, "id"), List.of(), Policy.IMMEDIATE, "session_id",
            "session_id", CampaignState::getId, CampaignState::getSessionId, CampaignState::getSessionId,
            s -> Stored.of(new CampaignStateRow(s.getId(), s.getSessionId(), s.getName(), s.getIcon(),
                    s.isHasDuration(), s.isMayAct(), s.getSortOrder(), name(s.getCountsAt()))),
            stored -> {
                CampaignStateRow row = (CampaignStateRow) stored.row();
                CampaignState s = new CampaignState();
                s.setId(row.id());
                s.setSessionId(row.sessionId());
                s.setName(row.name());
                s.setIcon(row.icon());
                s.setHasDuration(row.hasDuration());
                s.setMayAct(row.mayAct());
                s.setSortOrder(row.sortOrder());
                s.setCountsAt(row.countsAt() == null ? CampaignState.CountsAt.NEW_ROUND
                        : CampaignState.CountsAt.valueOf(row.countsAt()));
                return s;
            });

    public static final Kind<CampaignSkill> CAMPAIGN_SKILL = new Kind<>("skill", CampaignSkill.class,
            RowTable.of("campaign_skill", CampaignSkillRow.class, "id"), List.of(), Policy.IMMEDIATE, "session_id",
            "session_id", CampaignSkill::getId, CampaignSkill::getSessionId, CampaignSkill::getSessionId,
            s -> Stored.of(new CampaignSkillRow(s.getId(), s.getSessionId(), s.getName(), s.isGroup(),
                    s.getSortOrder())),
            stored -> {
                CampaignSkillRow row = (CampaignSkillRow) stored.row();
                CampaignSkill s = new CampaignSkill();
                s.setId(row.id());
                s.setSessionId(row.sessionId());
                s.setName(row.name());
                s.setGroup(row.isGroup());
                s.setSortOrder(row.sortOrder());
                return s;
            });

    public static final Kind<CampaignStat> CAMPAIGN_STAT = new Kind<>("stat", CampaignStat.class,
            RowTable.of("campaign_stat", CampaignStatRow.class, "id"), List.of(), Policy.IMMEDIATE, "session_id",
            "session_id", CampaignStat::getId, CampaignStat::getSessionId, CampaignStat::getSessionId,
            s -> Stored.of(new CampaignStatRow(s.getId(), s.getSessionId(), s.getName(), s.getAbbreviation(),
                    s.getSortOrder())),
            stored -> {
                CampaignStatRow row = (CampaignStatRow) stored.row();
                CampaignStat s = new CampaignStat();
                s.setId(row.id());
                s.setSessionId(row.sessionId());
                s.setName(row.name());
                s.setAbbreviation(row.abbreviation());
                s.setSortOrder(row.sortOrder());
                return s;
            });

    public static final Kind<CampaignGear> CAMPAIGN_GEAR = new Kind<>("gear", CampaignGear.class,
            RowTable.of("campaign_gear", CampaignGearRow.class, "id"), List.of(), Policy.IMMEDIATE, "session_id",
            "session_id", CampaignGear::getId, CampaignGear::getSessionId, CampaignGear::getSessionId,
            g -> Stored.of(new CampaignGearRow(g.getId(), g.getSessionId(), g.getName(),
                    JsonColumn.GEAR_EFFECTS.write(g.getEffects()), g.getSortOrder(),
                    JsonColumn.WEAPON.write(g.getWeapon()))),
            stored -> {
                CampaignGearRow row = (CampaignGearRow) stored.row();
                CampaignGear g = new CampaignGear();
                g.setId(row.id());
                g.setSessionId(row.sessionId());
                g.setName(row.name());
                g.setEffects(JsonColumn.GEAR_EFFECTS.read(row.effects()));
                g.setSortOrder(row.sortOrder());
                g.setWeapon(JsonColumn.WEAPON.read(row.weaponStats()));
                return g;
            });

    /** The creature library's NPCs, written in the committing transaction as the gear library is. */
    public static final Kind<CampaignCreature> CAMPAIGN_CREATURE = new Kind<>("creature", CampaignCreature.class,
            RowTable.of("campaign_creature", CampaignCreatureRow.class, "id"), List.of(), Policy.IMMEDIATE,
            "session_id", "session_id", CampaignCreature::getId, CampaignCreature::getSessionId,
            CampaignCreature::getSessionId,
            c -> Stored.of(new CampaignCreatureRow(c.getId(), c.getSessionId(), c.getName(), c.getForm(),
                    c.getDescription(), c.getSize(), c.getColor(), c.getImageId(),
                    c.getSource() == null ? null : c.getSource().projectId(),
                    c.getSource() == null ? null : c.getSource().name())),
            stored -> {
                CampaignCreatureRow row = (CampaignCreatureRow) stored.row();
                CampaignCreature c = new CampaignCreature();
                c.setId(row.id());
                c.setSessionId(row.sessionId());
                c.setName(row.name());
                c.setForm(row.form());
                c.setDescription(row.description());
                c.setSize(row.size());
                c.setColor(row.color());
                c.setImageId(row.imageId());
                c.setSource(row.sourceProjectId() == null ? null
                        : new CreatureSource(row.sourceProjectId(), row.sourceForm()));
                return c;
            });

    public static final Kind<HitLocationTable> HIT_LOCATION_TABLE = new Kind<>("hit location table",
            HitLocationTable.class, RowTable.of("hit_location_table", HitLocationTableRow.class, "id"), List.of(),
            Policy.IMMEDIATE, "session_id", "session_id", HitLocationTable::getId, HitLocationTable::getSessionId,
            HitLocationTable::getSessionId,
            t -> Stored.of(new HitLocationTableRow(t.getId(), t.getSessionId(), t.getName(),
                    JsonColumn.HIT_ROLLS.write(t.getRolls()), t.getSortOrder(), part(t.getTotalBox(), Box::x),
                    part(t.getTotalBox(), Box::y),
                    part(t.getTotalBox(), Box::w), part(t.getTotalBox(), Box::h),
                    part(t.getRollBox(), Box::x), part(t.getRollBox(), Box::y),
                    part(t.getRollBox(), Box::w), part(t.getRollBox(), Box::h))),
            stored -> {
                HitLocationTableRow row = (HitLocationTableRow) stored.row();
                HitLocationTable t = new HitLocationTable();
                t.setId(row.id());
                t.setSessionId(row.sessionId());
                t.setName(row.name());
                t.setRolls(JsonColumn.HIT_ROLLS.read(row.rolls()));
                t.setSortOrder(row.sortOrder());
                t.setTotalBox(whole(row.totalBoxX(), row.totalBoxY(), row.totalBoxW(), row.totalBoxH(), Box::new));
                t.setRollBox(whole(row.rollBoxX(), row.rollBoxY(), row.rollBoxW(), row.rollBoxH(), Box::new));
                return t;
            });

    public static final Kind<HitLocation> HIT_LOCATION = new Kind<>("hit location", HitLocation.class,
            RowTable.of("hit_location", HitLocationRow.class, "id"), List.of(), Policy.IMMEDIATE, "session_id",
            "session_id", HitLocation::getId, HitLocation::getSessionId, HitLocation::getSessionId,
            l -> Stored.of(new HitLocationRow(l.getId(), l.getSessionId(), l.getTableId(), l.getNumber(), l.getName(),
                    JsonColumn.ROLL_RANGES.write(l.getRolls()), l.getSortOrder(), part(l.getBox(), Box::x),
                    part(l.getBox(), Box::y), part(l.getBox(), Box::w), part(l.getBox(), Box::h))),
            stored -> {
                HitLocationRow row = (HitLocationRow) stored.row();
                HitLocation l = new HitLocation();
                l.setId(row.id());
                l.setSessionId(row.sessionId());
                l.setTableId(row.tableId());
                l.setNumber(row.locationNumber());
                l.setName(row.name());
                l.setRolls(JsonColumn.ROLL_RANGES.read(row.rolls()));
                l.setSortOrder(row.sortOrder());
                l.setBox(whole(row.boxX(), row.boxY(), row.boxW(), row.boxH(), Box::new));
                return l;
            });

    public static final Kind<CharacterSheet> CHARACTER_SHEET = new Kind<>("sheet", CharacterSheet.class,
            RowTable.of("character_sheet", CharacterSheetRow.class, "character_id"),
            List.of(RowTable.child("character_stat", CharacterStatRow.class, "character_id"),
                    RowTable.child("character_location_hp", CharacterLocationHpRow.class, "character_id")),
            Policy.DELAYED, "session_id", "session_id", CharacterSheet::getCharacterId, CharacterSheet::getSessionId,
            CharacterSheet::getSessionId,
            s -> new Stored(new CharacterSheetRow(s.getCharacterId(), s.getSessionId(), s.getTotalHpMax(),
                    s.getTotalHpCurrent(), s.getTotalAp(), s.getHitLocationTableId(), s.getSource(),
                    JsonColumn.SHEET_DATA.write(s.getData())),
                    List.of(map(s.getStats(), v -> new CharacterStatRow(s.getCharacterId(), v.getStatId(),
                                    v.getValue(), v.getModifier())),
                            map(s.getLocations(), l -> new CharacterLocationHpRow(s.getCharacterId(),
                                    l.getLocationId(), l.getMaxHp(), l.getCurrentHp(), l.getAp())))),
            stored -> {
                CharacterSheetRow row = (CharacterSheetRow) stored.row();
                CharacterSheet s = new CharacterSheet(row.characterId(), row.sessionId());
                s.setTotalHpMax(row.totalHpMax());
                s.setTotalHpCurrent(row.totalHpCurrent());
                s.setTotalAp(row.totalAp());
                s.setHitLocationTableId(row.hitLocationTableId());
                s.setSource(row.source());
                s.setData(JsonColumn.SHEET_DATA.read(row.data()));
                s.setStats(new ArrayList<>(map(stored.<CharacterStatRow>children(0),
                        v -> new CharacterSheet.StatValue(v.statId(), v.value(), v.modifier()))));
                s.setLocations(new ArrayList<>(map(stored.<CharacterLocationHpRow>children(1),
                        l -> new CharacterSheet.LocationHp(l.locationId(), l.maxHp(), l.currentHp(), l.ap()))));
                return s;
            });

    public static final Kind<Token> TOKEN = new Kind<>("token", Token.class,
            RowTable.of("token", TokenRow.class, "id"),
            List.of(RowTable.child("token_state", TokenStateRow.class, "token_id"),
                    RowTable.child("token_wound", TokenWoundRow.class, "token_id"),
                    RowTable.child("token_weapon", TokenWeaponRow.class, "token_id")),
            Policy.DELAYED, "session_id", "map_id", Token::getId, Token::getSessionId, Token::getMapId,
            t -> new Stored(new TokenRow(t.getId(), t.getCharacterId(), t.getSessionId(), t.getMapId(),
                    name(t.getType()), t.getLabel(), t.getX(), t.getY(), t.getRotation(), t.getColor(),
                    t.getOwnerParticipantId(), t.getImageId(), t.getVisionRadius(), t.getDarkSight(),
                    JsonColumn.LIGHT.write(t.getLight()), t.isRevealed(), t.isActed(), micros(t.getCreatedAt()),
                    t.getSize(), t.getElevation()),
                    List.of(indexed(t.getStates(), (s, i) -> new TokenStateRow(t.getId(), s.getStateId(),
                                    s.getTurnsLeft(), i, s.getTurnOf())),
                            indexed(t.getWounds(), (w, i) -> new TokenWoundRow(t.getId(), i, w.getName(),
                                    w.getCurrentHp(), w.getMaxHp())),
                            indexed(t.getWeapons(), (w, i) -> new TokenWeaponRow(t.getId(), i, w.getName(),
                                    JsonColumn.WEAPON.write(w.getStats()))))),
            stored -> {
                TokenRow row = (TokenRow) stored.row();
                Token t = new Token();
                t.setId(row.id());
                t.setCharacterId(row.characterId());
                t.setSessionId(row.sessionId());
                t.setMapId(row.mapId());
                t.setType(row.type() == null ? null : TokenType.valueOf(row.type()));
                t.setLabel(row.label());
                t.setX(row.x());
                t.setY(row.y());
                t.setRotation(row.rotation());
                t.setColor(row.color());
                t.setOwnerParticipantId(row.ownerParticipantId());
                t.setImageId(row.imageId());
                t.setVisionRadius(row.visionRadius());
                t.setDarkSight(row.darkSight());
                t.setSize(row.size());
                t.setElevation(row.elevation());
                t.setLight(JsonColumn.LIGHT.read(row.light()));
                t.setRevealed(row.revealed());
                t.setActed(row.acted());
                t.setCreatedAt(row.createdAt());
                t.setStates(new ArrayList<>(map(sorted(stored.<TokenStateRow>children(0), TokenStateRow::sortOrder),
                        s -> new TokenState(s.stateId(), s.turnsLeft(), s.turnOf()))));
                t.setWounds(new ArrayList<>(map(sorted(stored.<TokenWoundRow>children(1), TokenWoundRow::sortOrder),
                        w -> new TokenWound(w.name(), w.currentHp(), w.maxHp()))));
                t.setWeapons(new ArrayList<>(map(sorted(stored.<TokenWeaponRow>children(2),
                        TokenWeaponRow::sortOrder), w -> new TokenWeapon(w.name(),
                        JsonColumn.WEAPON.read(w.stats())))));
                return t;
            });

    public static final Kind<Wall> WALL = new Kind<>("wall", Wall.class,
            RowTable.of("wall", WallRow.class, "id"), List.of(), Policy.DELAYED, "session_id", "map_id",
            Wall::getId, Wall::getSessionId, Wall::getMapId,
            w -> Stored.of(new WallRow(w.getId(), w.getSessionId(), w.getMapId(), w.getX1(), w.getY1(), w.getX2(),
                    w.getY2(), name(w.getKind()), w.isDoorOpen(), w.isRevealed(), w.getColor(), w.getObjectId(),
                    micros(w.getCreatedAt()),
                    name(w.getThickness() == null ? WallThickness.THIN : w.getThickness()),
                    name(w.getCap() == null ? WallCap.ROUND : w.getCap()), w.getBends(), w.getCurveId())),
            stored -> {
                WallRow row = (WallRow) stored.row();
                Wall w = new Wall();
                w.setId(row.id());
                w.setSessionId(row.sessionId());
                w.setMapId(row.mapId());
                w.setX1(row.x1());
                w.setY1(row.y1());
                w.setX2(row.x2());
                w.setY2(row.y2());
                w.setKind(row.kind() == null ? null : WallKind.valueOf(row.kind()));
                w.setDoorOpen(row.doorOpen());
                w.setRevealed(row.revealed());
                w.setColor(row.color());
                w.setObjectId(row.objectId());
                w.setCreatedAt(row.createdAt());
                w.setThickness(row.thickness() == null ? WallThickness.THIN : WallThickness.valueOf(row.thickness()));
                w.setCap(row.cap() == null ? WallCap.ROUND : WallCap.valueOf(row.cap()));
                w.setBends(row.bends());
                w.setCurveId(row.curveId());
                return w;
            });

    public static final Kind<MapObject> MAP_OBJECT = new Kind<>("object", MapObject.class,
            RowTable.of("map_object", MapObjectRow.class, "id"), List.of(), Policy.DELAYED, "session_id", "map_id",
            MapObject::getId, MapObject::getSessionId, MapObject::getMapId,
            o -> Stored.of(new MapObjectRow(o.getId(), o.getSessionId(), o.getMapId(), o.getName(),
                    o.getDescription(), o.getImageId(), o.getOverheadImageId(), o.getColor(), o.getX(), o.getY(),
                    o.getWidth(), o.getHeight(), o.getRotation(), o.isPlayersCanMove(), o.isLocked(),
                    o.isRevealed(), o.isBlocksVision(), o.getVisionLimit(),
                    JsonColumn.LIGHT.write(o.getLight()), o.getOpacity(), o.isRound(), o.getStackOrder(),
                    micros(o.getCreatedAt()), JsonColumn.OBJECT_ATTRIBUTES.write(o.getAttributes()))),
            stored -> {
                MapObjectRow row = (MapObjectRow) stored.row();
                MapObject o = new MapObject();
                o.setId(row.id());
                o.setSessionId(row.sessionId());
                o.setMapId(row.mapId());
                o.setName(row.name());
                o.setDescription(row.description());
                o.setImageId(row.imageId());
                o.setOverheadImageId(row.overheadImageId());
                o.setColor(row.color());
                o.setX(row.x());
                o.setY(row.y());
                o.setWidth(row.width());
                o.setHeight(row.height());
                o.setRotation(row.rotation());
                o.setPlayersCanMove(row.playersCanMove());
                o.setLocked(row.locked());
                o.setRevealed(row.revealed());
                o.setBlocksVision(row.blocksVision());
                o.setVisionLimit(row.visionLimit());
                o.setLight(JsonColumn.LIGHT.read(row.light()));
                o.setOpacity(row.opacity());
                o.setRound(row.round());
                o.setStackOrder(row.stackOrder());
                o.setAttributes(JsonColumn.OBJECT_ATTRIBUTES.read(row.attributes()));
                o.setCreatedAt(row.createdAt());
                return o;
            });

    public static final Kind<MapFloor> MAP_FLOOR = new Kind<>("floor", MapFloor.class,
            RowTable.of("map_floor", MapFloorRow.class, "id"), List.of(), Policy.DELAYED, "session_id", "map_id",
            MapFloor::getId, MapFloor::getSessionId, MapFloor::getMapId,
            f -> Stored.of(new MapFloorRow(f.getId(), f.getSessionId(), f.getMapId(), f.getName(), f.getPoints(),
                    f.getImageId(), f.getTileSquares(), f.getRotation(), f.getOffsetX(), f.getOffsetY(),
                    f.getSoftEdge(), f.getOpacity(), f.getStackOrder(), micros(f.getCreatedAt()))),
            stored -> {
                MapFloorRow row = (MapFloorRow) stored.row();
                MapFloor f = new MapFloor();
                f.setId(row.id());
                f.setSessionId(row.sessionId());
                f.setMapId(row.mapId());
                f.setName(row.name());
                f.setPoints(row.points());
                f.setImageId(row.imageId());
                f.setTileSquares(row.tileSquares());
                f.setRotation(row.rotation());
                f.setOffsetX(row.offsetX());
                f.setOffsetY(row.offsetY());
                f.setSoftEdge(row.softEdge());
                f.setOpacity(row.opacity());
                f.setStackOrder(row.stackOrder());
                f.setCreatedAt(row.createdAt());
                return f;
            });

    public static final Kind<Stroke> STROKE = new Kind<>("drawing", Stroke.class,
            RowTable.of("stroke", StrokeRow.class, "id"), List.of(), Policy.DELAYED, "session_id", "map_id",
            Stroke::getId, Stroke::getSessionId, Stroke::getMapId,
            s -> Stored.of(new StrokeRow(s.getId(), s.getSessionId(), s.getMapId(), s.getColor(), s.getWidth(),
                    s.getPoints(), s.isPlayerDrawn(), s.getAuthorParticipantId(), micros(s.getCreatedAt()))),
            stored -> {
                StrokeRow row = (StrokeRow) stored.row();
                Stroke s = new Stroke();
                s.setId(row.id());
                s.setSessionId(row.sessionId());
                s.setMapId(row.mapId());
                s.setColor(row.color());
                s.setWidth(row.width());
                s.setPoints(row.points());
                s.setPlayerDrawn(row.playerDrawn());
                s.setAuthorParticipantId(row.authorParticipantId());
                s.setCreatedAt(row.createdAt());
                return s;
            });

    public static final Kind<Note> NOTE = new Kind<>("note", Note.class,
            RowTable.of("note", NoteRow.class, "id"), List.of(), Policy.DELAYED, "session_id", "map_id",
            Note::getId, Note::getSessionId, Note::getMapId,
            n -> Stored.of(new NoteRow(n.getId(), n.getSessionId(), n.getMapId(), n.getTitle(), n.getPlayerText(),
                    n.getGmText(), n.getX(), n.getY(), n.isRevealed(), micros(n.getCreatedAt()))),
            stored -> {
                NoteRow row = (NoteRow) stored.row();
                Note n = new Note();
                n.setId(row.id());
                n.setSessionId(row.sessionId());
                n.setMapId(row.mapId());
                n.setTitle(row.title());
                n.setPlayerText(row.playerText());
                n.setGmText(row.gmText());
                n.setX(row.x());
                n.setY(row.y());
                n.setRevealed(row.revealed());
                n.setCreatedAt(row.createdAt());
                return n;
            });

    public static final Kind<Handout> HANDOUT = new Kind<>("handout", Handout.class,
            RowTable.of("handout", HandoutRow.class, "id"),
            List.of(RowTable.child("handout_player", HandoutPlayerRow.class, "handout_id")), Policy.DELAYED,
            "session_id", "session_id", Handout::getId, Handout::getSessionId, Handout::getSessionId,
            h -> new Stored(new HandoutRow(h.getId(), h.getSessionId(), h.getTitle(), h.getPlayerText(), h.getGmText(),
                    h.getImageId(), h.isRevealed(), h.isToAll(), micros(h.getShownAt()), micros(h.getCreatedAt()),
                    micros(h.getRecapOf()), h.isDiscordPost()),
                    List.of(map(h.getPlayers(), p -> new HandoutPlayerRow(h.getId(), p)))),
            stored -> {
                HandoutRow row = (HandoutRow) stored.row();
                Handout h = new Handout();
                h.setId(row.id());
                h.setSessionId(row.sessionId());
                h.setTitle(row.title());
                h.setPlayerText(row.playerText());
                h.setGmText(row.gmText());
                h.setImageId(row.imageId());
                h.setRevealed(row.revealed());
                h.setToAll(row.toAll());
                h.setPlayers(new ArrayList<>(map(stored.<HandoutPlayerRow>children(0), HandoutPlayerRow::participantId)));
                h.setShownAt(row.shownAt());
                h.setCreatedAt(row.createdAt());
                h.setRecapOf(row.recapOf());
                h.setDiscordPost(row.discordPost());
                return h;
            });

    public static final Kind<Clock> CLOCK = new Kind<>("clock", Clock.class,
            RowTable.of("clock", ClockRow.class, "id"), List.of(), Policy.DELAYED,
            "session_id", "session_id", Clock::getId, Clock::getSessionId, Clock::getSessionId,
            c -> Stored.of(new ClockRow(c.getId(), c.getSessionId(), c.getName(), c.getSegments(), c.getFilled(),
                    c.getKind().name(), c.isShown(), c.isPinned(), c.isPlayersFill(), micros(c.getCreatedAt()))),
            stored -> {
                ClockRow row = (ClockRow) stored.row();
                Clock c = new Clock();
                c.setId(row.id());
                c.setSessionId(row.sessionId());
                c.setName(row.name());
                c.setSegments(row.segments());
                c.setFilled(row.filled());
                c.setKind(ClockKind.valueOf(row.kind()));
                c.setShown(row.shown());
                c.setPinned(row.pinned());
                c.setPlayersFill(row.playersFill());
                c.setCreatedAt(row.createdAt());
                return c;
            });

    /** A map's fog state; its bitmaps are copied both ways, so what is kept never shares an array with an entity. */
    public static final Kind<FogState> FOG_STATE = new Kind<>("fog", FogState.class,
            RowTable.of("fog_state", FogStateRow.class, "map_id"), List.of(), Policy.DELAYED, null, "map_id",
            FogState::getMapId, FogState::getMapId, FogState::getMapId,
            f -> Stored.of(new FogStateRow(f.getMapId(), copy(f.getVisible()), copy(f.getExplored()),
                    copy(f.getDim()), copy(f.getSeenWalls()), micros(f.getUpdatedAt()))),
            stored -> {
                FogStateRow row = (FogStateRow) stored.row();
                FogState f = new FogState(row.mapId(), copy(row.visible()), copy(row.explored()),
                        copy(row.dim()), copy(row.seenWalls()));
                f.setUpdatedAt(row.updatedAt());
                return f;
            });

    /** What is on a travel map; its layers are copied both ways, as the fog's bitmaps are. */
    public static final Kind<TravelMap> TRAVEL_MAP = new Kind<>("travel map", TravelMap.class,
            RowTable.of("travel_map", TravelMapRow.class, "map_id"),
            List.of(RowTable.child("travel_party", TravelPartyRow.class, "map_id"),
                    RowTable.child("travel_party_member", TravelPartyMemberRow.class, "map_id")),
            Policy.DELAYED, null, "map_id", TravelMap::getMapId, TravelMap::getMapId, TravelMap::getMapId,
            t -> {
                TravelPicture picture = t.getPicture();
                return new Stored(new TravelMapRow(t.getMapId(), t.getColumns(), t.getRows(), copy(t.getTerrain()),
                        copy(t.getVegetation()), copy(t.getAltitude()), copy(t.getLines()), copy(t.getExplored()),
                        picture == null ? null : picture.imageId(), picture == null ? null : picture.scale(),
                        picture == null ? null : picture.x(), picture == null ? null : picture.y(),
                        copy(t.getPainted()), copy(t.getSideRoads())), List.of(partyRows(t), memberRows(t)));
            },
            stored -> {
                TravelMapRow row = (TravelMapRow) stored.row();
                return new TravelMap(row.mapId(), row.columns(), row.rows(), copy(row.terrain()),
                        copy(row.vegetation()), copy(row.altitude()), copy(row.lines()), copy(row.explored()),
                        copy(row.painted()), copy(row.sideRoads()), parties(stored), row.pictureId() == null ? null
                        : new TravelPicture(row.pictureId(), row.pictureScale(), row.pictureOffsetX(),
                                row.pictureOffsetY()));
            });

    private static @NonNull List<TravelPartyRow> partyRows(TravelMap map) {
        List<TravelPartyRow> rows = new ArrayList<>();
        for (TravelParty p : map.getParties()) {
            rows.add(new TravelPartyRow(map.getMapId(), p.id(), rows.size(), p.kind().name(), p.hex(), p.name(),
                    p.imageId(), p.hidden(), p.behind()));
        }
        return rows;
    }

    private static @NonNull List<TravelPartyMemberRow> memberRows(TravelMap map) {
        List<TravelPartyMemberRow> rows = new ArrayList<>();
        map.getParties().forEach(party -> party.members().forEach(character ->
                rows.add(new TravelPartyMemberRow(map.getMapId(), party.id(), character, rows.size()))));
        return rows;
    }

    private static @NonNull List<TravelParty> parties(Stored stored) {
        List<TravelPartyMemberRow> members = stored.children(1);
        return new ArrayList<>(map(stored.<TravelPartyRow>children(0), p -> new TravelParty(p.id(),
                TravelPartyKind.valueOf(p.kind()), p.hex(), p.name(), p.imageId(), p.hidden(), p.behind(),
                members.stream().filter(m -> m.partyId().equals(p.id())).map(TravelPartyMemberRow::characterId)
                        .toList())));
    }

    public static final Kind<TravelSite> TRAVEL_SITE = new Kind<>("site", TravelSite.class,
            RowTable.of("travel_site", TravelSiteRow.class, "id"), List.of(), Policy.DELAYED, "session_id", "map_id",
            TravelSite::getId, TravelSite::getSessionId, TravelSite::getMapId,
            s -> Stored.of(new TravelSiteRow(s.getId(), s.getSessionId(), s.getMapId(), s.getHex(), s.getType().name(),
                    s.getName(), s.getPlayerText(), s.getGmText(), s.isHidden(), s.getLocalMapId(),
                    micros(s.getCreatedAt()), s.getPlace())),
            stored -> {
                TravelSiteRow row = (TravelSiteRow) stored.row();
                TravelSite s = new TravelSite();
                s.setId(row.id());
                s.setSessionId(row.sessionId());
                s.setMapId(row.mapId());
                s.setHex(row.hex());
                s.setType(TravelSiteType.valueOf(row.type()));
                s.setName(row.name());
                s.setPlayerText(row.playerText());
                s.setGmText(row.gmText());
                s.setHidden(row.hidden());
                s.setLocalMapId(row.localMapId());
                s.setCreatedAt(row.createdAt());
                s.setPlace(row.place());
                return s;
            });

    /** Every kind, a thing's before those of the things that point at it. */
    public static final List<Kind<?>> ALL = List.of(GAME_SESSION, PARTICIPANT, GAME_MAP, CAMPAIGN_STATE,
            CAMPAIGN_SKILL, CAMPAIGN_STAT, CAMPAIGN_GEAR, CAMPAIGN_CREATURE, HIT_LOCATION_TABLE, HIT_LOCATION,
            CHARACTER_SHEET, TOKEN, WALL, MAP_OBJECT, MAP_FLOOR, STROKE, NOTE, FOG_STATE, TRAVEL_MAP, TRAVEL_SITE,
            HANDOUT, CLOCK);

    /** The kind whose ids a thing of this kind is known by: the map's for the fog and a travel map's land, kept per map. */
    public static Kind<?> idKind(Kind<?> kind) {
        return kind == FOG_STATE || kind == TRAVEL_MAP ? GAME_MAP : kind;
    }

    /** The kind of an entity class. */
    @SuppressWarnings("unchecked")
    public static <E> Kind<E> of(Class<E> type) {
        for (Kind<?> kind : ALL) {
            if (kind.type() == type) {
                return (Kind<E>) kind;
            }
        }
        throw new IllegalArgumentException("Not a kind of the play state: " + type);
    }

    static @Nullable Instant micros(@Nullable Instant instant) {
        return instant == null ? null : instant.truncatedTo(ChronoUnit.MICROS);
    }

    private static @Nullable String name(@Nullable Enum<?> value) {
        return value == null ? null : value.name();
    }

    /**
     * A part of a thing kept in columns of its own (an area's x, a box's width), as its column holds it: null when
     * there is no such thing (the map uses the default area, the box is not placed in the figure).
     */
    private static <T, V> @Nullable V part(@Nullable T whole, Function<T, V> part) {
        return whole == null ? null : part.apply(whole);
    }

    /** The four values a thing is kept as in its columns (an area's or a box's x, y, width and height). */
    private interface Four<V, T> {
        T of(V x, V y, V width, V height);
    }

    /** The thing of its four columns; null when any of them is null, as {@link #part} writes no thing. */
    private static <V, T> @Nullable T whole(@Nullable V x, @Nullable V y, @Nullable V width, @Nullable V height,
                                            Four<V, T> thing) {
        return x == null || y == null || width == null || height == null ? null : thing.of(x, y, width, height);
    }

    private static byte @Nullable [] copy(byte @Nullable [] bytes) {
        return bytes == null ? null : bytes.clone();
    }

    private static <T, R> @NonNull List<R> map(@Nullable List<T> list, Function<T, R> mapping) {
        return list == null ? List.of() : list.stream().map(mapping).toList();
    }

    private static <T> @NonNull List<T> sorted(List<T> list, java.util.function.ToIntFunction<T> order) {
        return list.stream().sorted(java.util.Comparator.comparingInt(order)).toList();
    }

    private interface Indexed<T, R> {
        R apply(T item, int index);
    }

    private static <T, R> @NonNull List<R> indexed(@Nullable List<T> list, Indexed<T, R> mapping) {
        return list == null ? List.of()
                : IntStream.range(0, list.size()).mapToObj(i -> mapping.apply(list.get(i), i)).toList();
    }
}
