package se.eris.rrpg.remoterpg.repository;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.MapFloor;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.store.TestPlayState;

import java.time.Instant;
import java.util.Comparator;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * What the repositories share: the things on a map are found and counted by their map, counts see the transaction's
 * changes, a campaign's lists come in their sort order, and a character's tokens and sheet are found in its campaign.
 */
class PlayRepositoryTests {

    private final GameSession session = new GameSession("Campaign", "JOIN");
    private final UUID campaign = session.getId();
    private final GameMap map = new GameMap(campaign, "Map", 0, true);
    private final GameMap other = new GameMap(campaign, "Other", 1, true);
    private final Wall first = wall(map, 20);
    private final Wall second = wall(map, 10);
    private final Wall elsewhere = wall(other, 0);
    private final CampaignStat strength = new CampaignStat(campaign, "Strength", "STR", 2);
    private final CampaignStat size = new CampaignStat(campaign, "Size", "SIZ", 1);
    private final CampaignStat dexterity = new CampaignStat(campaign, "Dexterity", "DEX", 1);
    private final TestPlayState play = new TestPlayState()
            .campaign(campaign, session, map, other, first, second, elsewhere, strength, size, dexterity);
    private final WallRepository walls = new WallRepository(play.state());

    private static Wall wall(GameMap map, int secondsMade) {
        Wall wall = new Wall(map.getSessionId(), map.getId(), 0, 0, 1, 1, WallKind.WALL);
        wall.setCreatedAt(Instant.ofEpochSecond(secondsMade));
        return wall;
    }

    @Test
    void aThingIsFoundOnItsOwnMapOnly() {
        play.readOnly(() -> {
            assertThat(walls.findByIdAndMapId(first.getId(), map.getId())).map(Wall::getId).contains(first.getId());
            assertThat(walls.findByIdAndMapId(elsewhere.getId(), map.getId())).isEmpty();
            assertThat(walls.findByIdAndMapId(UUID.randomUUID(), map.getId())).isEmpty();
            assertThat(walls.findByIdAndMapId(first.getId(), UUID.randomUUID())).as("no such map").isEmpty();
        });
    }

    @Test
    void theThingsOnAMapAreCounted() {
        play.readOnly(() -> {
            assertThat(walls.countByMapId(map.getId())).isEqualTo(2);
            assertThat(walls.countByMapId(other.getId())).isEqualTo(1);
            assertThat(walls.countByMapId(UUID.randomUUID())).isZero();
        });
    }

    @Test
    void aCountInATransactionSeesWhatItAdded_andWhatADeletionTookWithIt() {
        GameMapRepository maps = new GameMapRepository(play.state(), null);

        play.inTransaction(() -> {
            walls.save(wall(map, 30));
            maps.save(new GameMap(campaign, "Third", 2, true));
            assertThat(walls.countByMapId(map.getId())).isEqualTo(3);
            assertThat(maps.countBySessionId(campaign)).isEqualTo(3);

            maps.deleteById(other.getId());
            assertThat(maps.countBySessionId(campaign)).isEqualTo(2);
            assertThat(walls.countByMapId(other.getId())).as("its walls went with it").isZero();
            assertThat(walls.countByMapId(map.getId())).isEqualTo(3);
        });
    }

    @Test
    void aCharactersTokensAndSheetAreFoundInItsCampaign_thoseTheTransactionMadeToo() {
        Token hero = token(map, 20);
        Token copy = token(other, 10);
        copy.setCharacterId(hero.getCharacterId());
        Token stranger = token(map, 0);
        CharacterSheet sheet = new CharacterSheet(hero.getCharacterId(), campaign);
        TestPlayState board = new TestPlayState().campaign(campaign, session, map, other, hero, copy, stranger,
                sheet);
        TokenRepository tokens = new TokenRepository(board.state());
        CharacterSheetRepository sheets = new CharacterSheetRepository(board.state(), tokens);
        UUID elsewhere = UUID.randomUUID();

        board.readOnly(() -> {
            assertThat(tokens.findByCharacterId(campaign, hero.getCharacterId())).map(Token::getId)
                    .containsExactly(copy.getId(), hero.getId());
            assertThat(tokens.findByCharacterId(elsewhere, hero.getCharacterId())).isEmpty();
            assertThat(sheets.findIn(campaign, hero.getCharacterId())).map(CharacterSheet::getCharacterId)
                    .contains(hero.getCharacterId());
            assertThat(sheets.findIn(campaign, stranger.getCharacterId())).isEmpty();
            assertThat(sheets.findIn(elsewhere, hero.getCharacterId())).isEmpty();
        });
        board.inTransaction(() -> {
            Token another = token(map, 15);
            another.setCharacterId(hero.getCharacterId());
            tokens.save(another);
            Token newcomer = token(map, 30);
            tokens.save(newcomer);
            CharacterSheet made = sheets.save(new CharacterSheet(newcomer.getCharacterId(), campaign));

            assertThat(tokens.findByCharacterId(campaign, hero.getCharacterId())).map(Token::getId)
                    .containsExactly(copy.getId(), another.getId(), hero.getId());
            assertThat(tokens.findByCharacterId(campaign, newcomer.getCharacterId())).containsExactly(newcomer);
            assertThat(sheets.findIn(campaign, newcomer.getCharacterId())).containsSame(made);
            assertThat(sheets.findById(newcomer.getCharacterId())).containsSame(made);
            CharacterSheet heros = sheets.findIn(campaign, hero.getCharacterId()).orElseThrow();
            assertThat(sheets.findById(hero.getCharacterId())).containsSame(heros);
            assertThat(sheets.findById(stranger.getCharacterId())).isEmpty();
            assertThat(sheets.findById(UUID.randomUUID())).isEmpty();
        });
    }

    private static Token token(GameMap map, int secondsMade) {
        Token token = new Token(map.getSessionId(), map.getId(), TokenType.NPC, "Token", 0, 0, "#ffffff", null,
                null);
        token.setCreatedAt(Instant.ofEpochSecond(secondsMade));
        return token;
    }

    @Test
    void theThingsOnAMapComeInTheOrderTheyWereMadeIn() {
        play.readOnly(() -> assertThat(walls.findByMapIdOrderByCreatedAt(map.getId())).map(Wall::getId)
                .containsExactly(second.getId(), first.getId()));
    }

    @Test
    void aCampaignsListComesInItsSortOrder_thenById() {
        CampaignStatRepository stats = new CampaignStatRepository(play.state());
        UUID firstOfOne = size.getId().compareTo(dexterity.getId()) < 0 ? size.getId() : dexterity.getId();
        UUID secondOfOne = firstOfOne.equals(size.getId()) ? dexterity.getId() : size.getId();

        play.readOnly(() -> assertThat(stats.findBySessionIdOrderBySortOrder(campaign)).map(CampaignStat::getId)
                .containsExactly(firstOfOne, secondOfOne, strength.getId()));
    }

    /** Counts and the highest stack order read every one on the map or in the campaign, whatever their order. */
    @Test
    void countsAndTheHighestStackOrderReadEveryOneOfTheMapOrCampaign() {
        UUID texture = UUID.randomUUID();
        MapFloor low = new MapFloor(campaign, map.getId(), 1);
        low.setImageId(texture);
        MapFloor high = new MapFloor(campaign, map.getId(), 7);
        MapFloor away = new MapFloor(campaign, other.getId(), 9);
        away.setImageId(texture);
        MapObject pillar = new MapObject(campaign, map.getId(), "Pillar", null, 0, 0, 1, 1, 4);
        Stroke drawn = new Stroke(campaign, map.getId(), "#000000", 2, "[0,0,1,1]", true);
        Stroke gms = new Stroke(campaign, map.getId(), "#000000", 2, "[0,0,1,1]", false);
        TestPlayState board = new TestPlayState().campaign(campaign, session, map, other, high, low, away, pillar,
                drawn, gms);
        MapFloorRepository floors = new MapFloorRepository(board.state());
        MapObjectRepository objects = new MapObjectRepository(board.state());
        StrokeRepository strokes = new StrokeRepository(board.state());

        board.readOnly(() -> {
            assertThat(floors.maxStackOrder(map.getId())).isEqualTo(7);
            assertThat(floors.maxStackOrder(UUID.randomUUID())).isZero();
            assertThat(floors.findAllBySessionId(campaign)).filteredOn(f -> texture.equals(f.getImageId())).hasSize(2);
            assertThat(objects.maxStackOrder(map.getId())).isEqualTo(4);
            assertThat(objects.maxStackOrder(other.getId())).isZero();
            assertThat(strokes.countByMapIdAndPlayerDrawnTrue(map.getId())).isOne();
        });
    }

    /**
     * The counts behind the players' limits (drawings by players, a player's tokens) are taken on the rows: with the
     * transaction's changes, saved or not, and without a copy of everything on the map for the transaction to keep.
     */
    @Test
    void thePlayersLimitsAreCountedWithTheTransactionsChanges_andWithoutACopyOfEachThing() {
        UUID player = UUID.randomUUID();
        UUID another = UUID.randomUUID();
        Stroke drawn = new Stroke(campaign, map.getId(), "#000000", 2, "[0,0,1,1]", true);
        Stroke alsoDrawn = new Stroke(campaign, map.getId(), "#000000", 2, "[0,0,2,2]", true);
        Stroke gms = new Stroke(campaign, map.getId(), "#000000", 2, "[0,0,1,1]", false);
        Stroke away = new Stroke(campaign, other.getId(), "#000000", 2, "[0,0,1,1]", true);
        Token mine = token(map, player);
        Token theirs = token(map, another);
        Token nobodys = token(map, null);
        Token mineElsewhere = token(other, player);
        TestPlayState board = new TestPlayState().campaign(campaign, session, map, other, drawn, alsoDrawn, gms, away,
                mine, theirs, nobodys, mineElsewhere);
        StrokeRepository strokes = new StrokeRepository(board.state());
        TokenRepository tokens = new TokenRepository(board.state());

        board.inTransaction(() -> {
            assertThat(strokes.countByMapIdAndPlayerDrawnTrue(map.getId())).isEqualTo(2);
            assertThat(strokes.countByMapIdAndPlayerDrawnTrue(other.getId())).isOne();
            assertThat(strokes.countByMapIdAndPlayerDrawnTrue(UUID.randomUUID())).as("no such map").isZero();
            assertThat(tokens.countByMapIdAndOwnerParticipantId(map.getId(), player)).isOne();
            assertThat(tokens.countByMapIdAndOwnerParticipantId(map.getId(), null)).isOne();
            assertThat(tokens.countByMapIdAndOwnerParticipantId(map.getId(), UUID.randomUUID())).isZero();
            assertThat(tokens.countByMapIdAndOwnerParticipantId(UUID.randomUUID(), player)).as("no such map").isZero();
            assertThat(board.copies()).as("counting makes no copies").isZero();

            strokes.save(new Stroke(campaign, map.getId(), "#000000", 2, "[0,0,3,3]", true));
            strokes.save(new Stroke(campaign, map.getId(), "#000000", 2, "[0,0,3,3]", false));
            assertThat(strokes.countByMapIdAndPlayerDrawnTrue(map.getId())).as("one more by a player").isEqualTo(3);
            strokes.deleteById(drawn.getId());
            assertThat(strokes.countByMapIdAndPlayerDrawnTrue(map.getId())).as("one erased").isEqualTo(2);

            // A change that is not saved counts too, as it is written when the transaction commits.
            tokens.findById(theirs.getId()).orElseThrow().setOwnerParticipantId(player);
            assertThat(tokens.countByMapIdAndOwnerParticipantId(map.getId(), player)).isEqualTo(2);
            assertThat(tokens.countByMapIdAndOwnerParticipantId(map.getId(), another)).isZero();
            tokens.save(token(map, player));
            assertThat(tokens.countByMapIdAndOwnerParticipantId(map.getId(), player)).isEqualTo(3);
            assertThat(tokens.countByMapIdAndOwnerParticipantId(other.getId(), player)).isOne();
        });
        board.readOnly(() -> {
            assertThat(strokes.countByMapIdAndPlayerDrawnTrue(map.getId())).as("as committed").isEqualTo(2);
            assertThat(tokens.countByMapIdAndOwnerParticipantId(map.getId(), player)).isEqualTo(3);
        });
    }

    private Token token(GameMap on, UUID owner) {
        return new Token(campaign, on.getId(), TokenType.PC, "Token", 0, 0, "#ffffff", owner, null);
    }

    @Test
    void thingsMadeAtOnceAreOrderedById_andStackedOnesByTheirStackOrderFirst() {
        record Thing(int stackOrder, Instant createdAt, UUID id) {
        }
        Instant now = Instant.now();
        UUID low = new UUID(0, 1);
        UUID high = new UUID(0, 2);
        Comparator<Thing> made = PlayRepository.made(Thing::createdAt, Thing::id);
        Comparator<Thing> stacked = PlayRepository.stacked(Thing::stackOrder, Thing::createdAt, Thing::id);

        assertThat(made.compare(new Thing(0, now, high), new Thing(0, now, low))).isPositive();
        assertThat(made.compare(new Thing(0, now, high), new Thing(0, now.plusSeconds(1), low))).isNegative();
        assertThat(stacked.compare(new Thing(1, now, low), new Thing(0, now.plusSeconds(1), high))).isPositive();
        assertThat(stacked.compare(new Thing(0, now, high), new Thing(0, now, low))).isPositive();
    }
}
