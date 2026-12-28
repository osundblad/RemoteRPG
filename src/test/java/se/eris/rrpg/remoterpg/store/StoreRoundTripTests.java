package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.domain.CampaignGear;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.CampaignSkill;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.CampaignState;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.FogState;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Handout;
import se.eris.rrpg.remoterpg.domain.GearEffects;
import se.eris.rrpg.remoterpg.domain.HitLocation;
import se.eris.rrpg.remoterpg.domain.HitLocationTable;
import se.eris.rrpg.remoterpg.domain.HitRoll;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.MapFloor;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.PlacementArea;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.RollRange;
import se.eris.rrpg.remoterpg.domain.SheetData;
import se.eris.rrpg.remoterpg.domain.SheetGear;
import se.eris.rrpg.remoterpg.domain.SkillValue;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenState;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TokenWeapon;
import se.eris.rrpg.remoterpg.domain.TokenWound;
import se.eris.rrpg.remoterpg.domain.TravelMap;
import se.eris.rrpg.remoterpg.domain.TravelPicture;
import se.eris.rrpg.remoterpg.domain.TravelSite;
import se.eris.rrpg.remoterpg.domain.TravelSiteType;
import se.eris.rrpg.remoterpg.domain.TravelTerrain;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.domain.WeaponStats;
import se.eris.rrpg.remoterpg.dto.HitLocationDto.Box;

import java.sql.Connection;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * What the store keeps of a campaign is what a load reads back from the database after it was written: every kind,
 * every column (JSON, nulls, bitmaps, times), the order of child rows; also after changes and deletions.
 */
@ApplicationTest
class StoreRoundTripTests {

    @Autowired
    private PlayState state;
    @Autowired
    private CampaignLoader loader;
    @Autowired
    private PlatformTransactionManager transactions;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private DelayedWrites delayed;

    private void inTransaction(Runnable work) {
        new TransactionTemplate(transactions).executeWithoutResult(_ -> work.run());
    }

    private void assertReadBackAsKept(UUID campaignId) {
        CampaignRows kept = state.committed(campaignId);
        CampaignRows read = loader.load(campaignId);
        for (Kind<?> kind : Kinds.ALL) {
            assertThat(read.all(kind).toList()).as(kind.name())
                    .containsExactlyInAnyOrderElementsOf(kept.all(kind).toList());
        }
    }

    /** A database that hangs would else hold up the writer, and the campaign it writes, for good. */
    @Test
    void theWriterGivesUpOnAnAnswerThatDoesNotCome_andTheNextTransactionWaitsAsBefore() {
        assertThatThrownBy(() -> inTransaction(() -> {
            state.writer().waitForAnswers(200);
            jdbc.execute("select pg_sleep(5)");
        })).satisfies(e -> assertThat(DatabaseAway.is(e)).isTrue());
        inTransaction(() -> state.writer().waitForAnswers(200));

        inTransaction(() -> assertThat(jdbc.execute((ConnectionCallback<Integer>) Connection::getNetworkTimeout))
                .isZero());
    }

    @Test
    void aTokensStatesAreReadBackInTheOrderTheyWereSet_whereverTheDatabaseKeepsTheirRows() {
        GameSession campaign = new GameSession("States", "ST" + UUID.randomUUID().toString().substring(0, 8));
        UUID id = campaign.getId();
        GameMap map = new GameMap(id, "Map", 0, true);
        CampaignState prone = new CampaignState(id, "Prone", "prone", false, true, 0);
        CampaignState stunned = new CampaignState(id, "Stunned", "stun", true, false, 1);
        CampaignState blind = new CampaignState(id, "Blind", "blind", true, true, 2);
        Token hero = new Token(id, map.getId(), TokenType.PC, "Hero", 0, 0, "#ffffff", null, null);
        List.of(blind, prone, stunned).forEach(s -> hero.getStates().add(new TokenState(s.getId(), 2)));
        inTransaction(() -> {
            state.save(Kinds.GAME_SESSION, campaign);
            state.save(Kinds.GAME_MAP, map);
            List.of(prone, stunned, blind).forEach(s -> state.save(Kinds.CAMPAIGN_STATE, s));
            state.save(Kinds.TOKEN, hero);
        });

        // An update stores a row anew, after the others: the first state's row is the last in the table now.
        inTransaction(() -> assertThat(jdbc.update("update token_state set turns_left = 3 where token_id = ? and "
                + "state_id = ?", hero.getId(), blind.getId())).isEqualTo(1));

        Token read = Kinds.TOKEN.toEntity().apply(loader.load(id).get(Kinds.TOKEN, hero.getId()));
        assertThat(read.getStates()).extracting(TokenState::getStateId)
                .containsExactly(blind.getId(), prone.getId(), stunned.getId());
        assertThat(read.getStates()).extracting(TokenState::getTurnsLeft).containsExactly(3, 2, 2);
        inTransaction(() -> state.delete(Kinds.GAME_SESSION, id, id));
    }

    @Test
    void aTokenWhoseStatesAreStoredOutOfOrder_isNotChangedByATransactionThatOnlyReadsIt() {
        GameSession campaign = new GameSession("Unchanged", "UC" + UUID.randomUUID().toString().substring(0, 8));
        UUID id = campaign.getId();
        GameMap map = new GameMap(id, "Map", 0, true);
        CampaignState prone = new CampaignState(id, "Prone", "prone", false, true, 0);
        CampaignState stunned = new CampaignState(id, "Stunned", "stun", true, false, 1);
        Token hero = new Token(id, map.getId(), TokenType.PC, "Hero", 0, 0, "#ffffff", null, null);
        hero.getStates().add(new TokenState(prone.getId(), 2));
        hero.getStates().add(new TokenState(stunned.getId(), 2));
        inTransaction(() -> {
            state.save(Kinds.GAME_SESSION, campaign);
            state.save(Kinds.GAME_MAP, map);
            List.of(prone, stunned).forEach(s -> state.save(Kinds.CAMPAIGN_STATE, s));
            state.save(Kinds.TOKEN, hero);
        });
        // The first state's row is stored anew, after the second's; then the campaign is read from the database.
        inTransaction(() -> assertThat(jdbc.update("update token_state set turns_left = 2 where token_id = ? and "
                + "state_id = ?", hero.getId(), prone.getId())).isEqualTo(1));
        StoreProbe.forget(state, id);
        CampaignRows loaded = state.committed(id);

        inTransaction(() -> assertThat(state.find(Kinds.TOKEN, id, hero.getId())).isPresent());

        assertThat(state.committed(id)).as("nothing committed").isSameAs(loaded);
        assertThat(delayed.hasUnwritten(id)).isFalse();
        inTransaction(() -> state.delete(Kinds.GAME_SESSION, id, id));
    }

    @Test
    void everyKindIsReadBackAsItWasKept_afterChangesAndDeletionsToo() {
        GameSession campaign = new GameSession("Round trip", "RT" + UUID.randomUUID().toString().substring(0, 8));
        campaign.setRules(CampaignRules.DEFAULT);
        UUID id = campaign.getId();
        GameMap map = new GameMap(id, "Map", 0, true);
        map.setPcArea(new PlacementArea(1, 2, 3, 4));
        map.setDark(true);
        map.setAmbientLight("#000102");
        map.setBakedLighting(true);
        map.setAmbientSight(40);
        GameMap inside = new GameMap(id, "Cave", 1, false);
        TravelSite cave = new TravelSite(UUID.randomUUID(), id, map.getId());
        cave.setHex(4);
        cave.setType(TravelSiteType.CAVE);
        cave.setName("Smugglers' cave");
        cave.setGmText("Six at night");
        cave.setHidden(true);
        cave.setLocalMapId(inside.getId());
        Participant gm = new Participant(id, "GM", Role.GM);
        Participant player = new Participant(id, "Player", Role.PLAYER);
        CampaignState prone = new CampaignState(id, "Prone", "prone", false, true, 0);
        CampaignState stunned = new CampaignState(id, "Stunned", "stun", true, false, 1);
        CampaignSkill skill = new CampaignSkill(id, "Climb", false, 0);
        CampaignStat strength = new CampaignStat(id, "Strength", "STR", 0);
        CampaignGear sword = new CampaignGear(id, "Sword", GearEffects.NONE, 0);
        sword.setWeapon(new WeaponStats("1d8", "Sword", 10, 10));
        HitLocationTable humanoid = new HitLocationTable(id, "Humanoid", HitRoll.only(20), 0);
        humanoid.setTotalBox(new Box(0.1, 0.2, 0.3, 0.4));
        humanoid.setRollBox(new Box(5, 6, 1, 1.5));
        HitLocation head = new HitLocation(id, humanoid.getId(), 1, "Head", RollRange.only(1, 3), 0);
        head.setBox(new Box(3, 0, 2, 2));
        HitLocation leg = new HitLocation(id, humanoid.getId(), 2, "Leg", RollRange.only(4, 20), 1);
        Token hero = new Token(id, map.getId(), TokenType.PC, "Hero", 10.5, 20.25, "#ffffff", player.getId(), null);
        hero.getStates().add(new TokenState(stunned.getId(), 3));
        hero.getStates().add(new TokenState(prone.getId(), null));
        hero.getWounds().add(new TokenWound("Head", 2, 5));
        hero.getWounds().add(new TokenWound("Leg", 1, 6));
        hero.getWeapons().add(new TokenWeapon("Sword", new WeaponStats("1d8", "Sword", 10, 9)));
        hero.setDarkSight(4);
        hero.setSize(2);
        hero.setElevation(-3);
        hero.setLight(new Light(6, "#ffffff", 1, false, true));
        CharacterSheet sheet = new CharacterSheet(hero.getCharacterId(), id);
        sheet.setTotalHpMax(12);
        sheet.setHitLocationTableId(humanoid.getId());
        sheet.setSource("{\"name\":\"Hero\"}");
        sheet.setData(SheetData.EMPTY.withSkills(List.of(new SkillValue("Climb", 40, 1, null)))
                .withGear(List.of(new SheetGear(UUID.randomUUID(), "Sword", true, GearEffects.NONE, null)))
                .withFields(Map.of("Age", "30")).withDescription("A **hero**"));
        sheet.getStats().add(new CharacterSheet.StatValue(strength.getId(), 14, -2));
        sheet.getLocations().add(new CharacterSheet.LocationHp(head.getId(), 5, 2, 1));
        sheet.getLocations().add(new CharacterSheet.LocationHp(leg.getId(), 6, 1));
        CharacterSheet bare = new CharacterSheet(UUID.randomUUID(), id); // empty data is kept as null
        Wall wall = new Wall(id, map.getId(), 0, 0, 100, 0, WallKind.DOOR);
        wall.setColor("#123456");
        Wall other = new Wall(id, map.getId(), 0, 0, 0, 100, WallKind.WALL);
        MapObject chest = new MapObject(id, map.getId(), "Chest", null, 5, 6, 7, 8, 1);
        chest.setVisionLimit(3);
        MapObject lamp = new MapObject(id, map.getId(), "Lamp", null, 5, 6, 7, 8, 2);
        lamp.setLight(new Light(4.5, "#ffcc88", 0.8, true, false));
        MapFloor planks = new MapFloor(id, map.getId(), 3);
        planks.setName("Planks");
        planks.setPoints("0.0,0.0,70.5,0.0,70.5,70.25");
        planks.setImageId(UUID.randomUUID());
        planks.setTileSquares(16);
        planks.setRotation(90.5);
        planks.setOffsetX(-7);
        planks.setOffsetY(3.5);
        planks.setSoftEdge(0.5);
        planks.setOpacity(0.8);
        Stroke line = new Stroke(id, map.getId(), "#ff0000", 2.5, "0,0,10,10", true);
        line.setAuthorParticipantId(player.getId());
        Note note = new Note(UUID.randomUUID(), id, map.getId(), "Note", 1, 2);
        note.setGmText("Secret");
        Handout letter = new Handout(UUID.randomUUID(), id, "Letter");
        letter.setGmText("Forged");
        letter.setImageId(UUID.randomUUID());
        letter.setToAll(false);
        letter.setPlayers(new ArrayList<>(List.of(player.getId())));
        letter.setRevealed(true);
        letter.setShownAt(Instant.parse("2026-12-11T18:00:00.123456789Z"));
        FogState fog = new FogState(map.getId(), new byte[]{1, 2, 3}, new byte[]{7}, new byte[]{5}, new byte[]{9, 9});

        inTransaction(() -> {
            state.save(Kinds.GAME_SESSION, campaign);
            List.of(gm, player).forEach(p -> state.save(Kinds.PARTICIPANT, p));
            state.save(Kinds.GAME_MAP, map);
            List.of(prone, stunned).forEach(s -> state.save(Kinds.CAMPAIGN_STATE, s));
            state.save(Kinds.CAMPAIGN_SKILL, skill);
            state.save(Kinds.CAMPAIGN_STAT, strength);
            state.save(Kinds.CAMPAIGN_GEAR, sword);
            state.save(Kinds.HIT_LOCATION_TABLE, humanoid);
            List.of(head, leg).forEach(l -> state.save(Kinds.HIT_LOCATION, l));
            state.save(Kinds.TOKEN, hero);
            List.of(sheet, bare).forEach(s -> state.save(Kinds.CHARACTER_SHEET, s));
            List.of(wall, other).forEach(w -> state.save(Kinds.WALL, w));
            List.of(chest, lamp).forEach(o -> state.save(Kinds.MAP_OBJECT, o));
            state.save(Kinds.MAP_FLOOR, planks);
            state.save(Kinds.STROKE, line);
            state.save(Kinds.NOTE, note);
            state.save(Kinds.HANDOUT, letter);
            state.save(Kinds.FOG_STATE, fog);
            state.save(Kinds.TRAVEL_MAP, TravelMap.blank(map.getId(), 6, 5, TravelTerrain.PLAIN));
            state.save(Kinds.GAME_MAP, inside);
            state.save(Kinds.TRAVEL_SITE, cave);
        });
        assertReadBackAsKept(id);
        assertThat(loader.load(id).get(Kinds.CHARACTER_SHEET, bare.getCharacterId()).row())
                .extracting("data").isNull();
        Token read = Kinds.TOKEN.toEntity().apply(loader.load(id).get(Kinds.TOKEN, hero.getId()));
        assertThat(read.getStates()).extracting(TokenState::getStateId).containsExactly(stunned.getId(),
                prone.getId());
        assertThat(read.getWounds()).extracting(TokenWound::getName).containsExactly("Head", "Leg");

        inTransaction(() -> {
            Token moved = state.find(Kinds.TOKEN, id, hero.getId()).orElseThrow();
            moved.setX(99);
            moved.getWounds().removeFirst();
            moved.getStates().removeLast();
            state.delete(Kinds.WALL, id, other.getId());
            FogState seen = state.find(Kinds.FOG_STATE, id, map.getId()).orElseThrow();
            seen.setExplored(new byte[]{7, 7, 7});
            TravelMap land = state.find(Kinds.TRAVEL_MAP, id, map.getId()).orElseThrow();
            land.getTerrain()[3] = TravelTerrain.HILLS.code();
            land.setPartyHex(7);
            land.setPartyImageId(UUID.randomUUID());
            land.setPicture(new TravelPicture(UUID.randomUUID(), 2.5, -7, 8));
            land.setPainted(9, true);
            land.getSideRoads()[4] = 0b100001;
            state.delete(Kinds.GAME_MAP, id, inside.getId()); // the map the cave leads to: cleared
            state.delete(Kinds.PARTICIPANT, id, player.getId()); // the token's owner: cleared
            state.delete(Kinds.HIT_LOCATION, id, leg.getId()); // the sheet's HP there: gone
        });
        assertReadBackAsKept(id);
        assertThat(state.find(Kinds.TRAVEL_MAP, id, map.getId()).orElseThrow().getTerrain()[3])
                .isEqualTo(TravelTerrain.HILLS.code());
        assertThat(state.find(Kinds.TRAVEL_SITE, id, cave.getId()).orElseThrow().getLocalMapId()).isNull();
        Token now = state.find(Kinds.TOKEN, id, hero.getId()).orElseThrow();
        assertThat(now.getOwnerParticipantId()).isNull();
        assertThat(state.find(Kinds.HANDOUT, id, letter.getId()).orElseThrow().getPlayers())
                .as("a player who leaves leaves the handouts' lists").isEmpty();
        assertThat(now.getWounds()).extracting(TokenWound::getName).containsExactly("Leg");
        assertThat(now.getStates()).extracting(TokenState::getStateId).containsExactly(stunned.getId());
        assertThat(state.find(Kinds.CHARACTER_SHEET, id, sheet.getCharacterId()).orElseThrow().getLocations())
                .hasSize(1);

        inTransaction(() -> state.delete(Kinds.GAME_MAP, id, map.getId()));
        assertReadBackAsKept(id);
        assertThat(state.committed(id).count(Kinds.TOKEN)).isZero();
        assertThat(state.committed(id).count(Kinds.MAP_FLOOR)).isZero();
        assertThat(state.committed(id).count(Kinds.FOG_STATE)).isZero();
        assertThat(state.committed(id).count(Kinds.TRAVEL_MAP)).isZero();
        assertThat(state.committed(id).count(Kinds.TRAVEL_SITE)).isZero();

        inTransaction(() -> state.delete(Kinds.GAME_SESSION, id, id));
        assertThat(loader.load(id)).isNull();
        assertThat(state.committed(id)).isNull();
    }

    /** As the maps from before V141 are stored, and those a version from before it saves. */
    @Test
    void aTravelMapThatDoesNotSayWhatIsPainted_isPaintedAllOver_withoutRoadsAlongTheSides() {
        byte[] layer = new byte[30];
        TravelMap map = Kinds.TRAVEL_MAP.toEntity().apply(Stored.of(new Rows.TravelMapRow(UUID.randomUUID(), 6, 5,
                layer, layer, new byte[60], layer, new byte[4], null, "The party", null, null, null, null, null, null,
                null)));
        assertThat(map.getPainted()).hasSize(4);
        assertThat(map.getSideRoads()).hasSize(30).containsOnly(0);
        assertThat(map.isPainted(29)).isTrue();
        assertThat(map.getPicture()).isNull();
    }
}
