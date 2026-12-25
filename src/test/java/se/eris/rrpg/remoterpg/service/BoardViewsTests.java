package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.NoteDto;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.store.TestPlayState;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * The board's records (tokens with their characters' descriptions, walls, objects, drawings, notes), worked out of a
 * campaign's committed state once and kept with it; within a transaction, with its changes.
 */
class BoardViewsTests {

    private final GameSession session = new GameSession("Campaign", "JOIN");
    private final UUID campaign = session.getId();
    private final GameMap map = new GameMap(campaign, "Map", 0, true);
    private final GameMap other = new GameMap(campaign, "Other", 1, true);
    private final Token second = token("Second", map, Instant.parse("2026-11-21T10:00:02Z"));
    private final Token first = token("First", map, Instant.parse("2026-11-21T10:00:01Z"));
    private final Token elsewhere = token("Elsewhere", other, Instant.parse("2026-11-21T10:00:00Z"));
    private final CharacterSheet sheet = new CharacterSheet(first.getCharacterId(), campaign);
    private final Wall laterWall = wall(Instant.parse("2026-11-21T10:00:05Z"));
    private final Wall earlierWall = wall(Instant.parse("2026-11-21T10:00:04Z"));
    private final MapObject top = object(2, Instant.parse("2026-11-21T10:00:00Z"));
    private final MapObject bottom = object(1, Instant.parse("2026-11-21T10:00:09Z"));
    private final Stroke stroke = new Stroke(campaign, map.getId(), "#000", 1, "0,0,1,1", false);
    private final Note note = new Note(UUID.randomUUID(), campaign, map.getId(), "Note", 1, 1);
    private final TestPlayState play = new TestPlayState();
    private final TokenCache tokens = new TokenCache(play.state());
    private final WallCache walls = new WallCache(play.state());
    private final ObjectCache objects = new ObjectCache(play.state());
    private final StrokeCache strokes = new StrokeCache(play.state());
    private final NoteCache notes = new NoteCache(play.state());
    private final TokenRepository tokenRows = new TokenRepository(play.state());

    BoardViewsTests() {
        sheet.setDescription("A **hero**");
        note.setGmText("Secret");
        play.campaign(campaign, session, map, other, second, first, elsewhere, sheet, laterWall, earlierWall, top,
                bottom, stroke, note);
    }

    private Token token(String label, GameMap on, Instant made) {
        Token token = new Token(campaign, on.getId(), TokenType.PC, label, 0, 0, "#fff", null, null);
        token.setCreatedAt(made);
        return token;
    }

    private Wall wall(Instant made) {
        Wall wall = new Wall(campaign, map.getId(), 0, 0, 1, 1, WallKind.WALL);
        wall.setCreatedAt(made);
        return wall;
    }

    private MapObject object(int stackOrder, Instant made) {
        MapObject object = new MapObject(campaign, map.getId(), "Crate", null, 0, 0, 1, 1, stackOrder);
        object.setCreatedAt(made);
        return object;
    }

    @Test
    void tokensAreByMapInTheOrderMade_withTheirCharactersDescriptions() {
        assertThat(tokens.onMap(campaign, map.getId())).extracting(TokenDto::label).containsExactly("First", "Second");
        assertThat(tokens.onMap(campaign, map.getId()).getFirst().description()).isEqualTo("A **hero**");
        assertThat(tokens.onMap(campaign, map.getId()).get(1).description()).isEmpty();
        assertThat(tokens.all(campaign)).hasSize(3);
        assertThat(tokens.token(campaign, other.getId(), elsewhere.getId())).isPresent();
        assertThat(tokens.descriptionOf(campaign, first.getCharacterId())).isEqualTo("A **hero**");
    }

    @Test
    void aTokenTakesTheDescriptionSetOnIt_elseItsCharacters() {
        Token copy = tokenRows.findById(first.getId()).orElseThrow();
        assertThat(tokens.dto(copy).description()).isEqualTo("A **hero**");
        copy.setDescription("Changed in this request");
        assertThat(tokens.dto(copy).description()).isEqualTo("Changed in this request");
    }

    @Test
    void wallsDrawingsAndNotesAreInTheOrderMade_objectsFromTheBottomOfTheStack() {
        assertThat(walls.onMap(campaign, map.getId())).extracting(WallDto::id)
                .containsExactly(earlierWall.getId(), laterWall.getId());
        assertThat(objects.onMap(campaign, map.getId())).extracting(MapObjectDto::id)
                .containsExactly(bottom.getId(), top.getId());
        assertThat(strokes.onMap(campaign, map.getId())).extracting(StrokeDto::id).containsExactly(stroke.getId());
        assertThat(notes.onMap(campaign, map.getId())).extracting(NoteDto::gmText).containsExactly("Secret");
        assertThat(walls.onMap(campaign, other.getId())).isEmpty();
    }

    @Test
    void whatIsWorkedOutIsKeptUntilTheCampaignChanges() {
        assertThat(tokens.onMap(campaign, map.getId())).isSameAs(tokens.onMap(campaign, map.getId()));
        assertThat(walls.onMap(campaign, map.getId())).isSameAs(walls.committedOnMap(campaign, map.getId()));
        var before = tokens.onMap(campaign, map.getId());

        play.inTransaction(() -> tokenRows.findById(second.getId()).orElseThrow().setX(50));
        assertThat(tokens.onMap(campaign, map.getId())).isNotSameAs(before);
        assertThat(tokens.onMap(campaign, map.getId()).get(1).x()).isEqualTo(50);
    }

    @Test
    void withinATransactionTheBoardIsAsItChangedIt_asCommittedItIsNot() {
        play.inTransaction(() -> {
            tokenRows.findById(first.getId()).orElseThrow().setLabel("Renamed");
            tokenRows.delete(tokenRows.findById(second.getId()).orElseThrow());

            assertThat(tokens.onMap(campaign, map.getId())).extracting(TokenDto::label).containsExactly("Renamed");
            assertThat(tokens.committedOnMap(campaign, map.getId())).extracting(TokenDto::label)
                    .containsExactly("First", "Second");
        });
        assertThat(tokens.committedOnMap(campaign, map.getId())).extracting(TokenDto::label)
                .containsExactly("Renamed");
    }

    @Test
    void aMapMadeInTheTransactionHasTheWallsMadeOnIt() {
        GameMap cellar = new GameMap(campaign, "Cellar", 2, true);
        Wall inIt = new Wall(campaign, cellar.getId(), 0, 0, 1, 1, WallKind.WALL);
        play.inTransaction(() -> {
            new GameMapRepository(play.state(), mock(JdbcTemplate.class)).save(cellar);
            new WallRepository(play.state()).save(inIt);

            assertThat(walls.onMap(campaign, cellar.getId())).extracting(WallDto::id).containsExactly(inIt.getId());
            assertThat(walls.committedOnMap(campaign, cellar.getId())).isEmpty();
        });
        assertThat(walls.committedOnMap(campaign, cellar.getId())).hasSize(1);
    }

    @Test
    void aCampaignOrMapThereIsNoneOfHasNothing() {
        assertThat(tokens.onMap(UUID.randomUUID(), map.getId())).isEmpty();
        assertThat(tokens.onMap(campaign, UUID.randomUUID())).isEmpty();
        assertThat(walls.onMap(UUID.randomUUID(), map.getId())).isEmpty();
        assertThat(tokens.descriptionOf(UUID.randomUUID(), first.getCharacterId())).isEmpty();
    }
}
