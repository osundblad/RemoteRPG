package se.eris.rrpg.remoterpg.service;

import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.MapFloorRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.NoteRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.service.BoardValidation.MAX_NOTES_PER_MAP;
import static se.eris.rrpg.remoterpg.service.BoardValidation.MAX_OBJECTS_PER_MAP;
import static se.eris.rrpg.remoterpg.service.BoardValidation.MAX_PLAYER_STROKES_PER_MAP;
import static se.eris.rrpg.remoterpg.service.BoardValidation.MAX_STROKES_PER_MAP;
import static se.eris.rrpg.remoterpg.service.BoardValidation.MAX_TOKENS_PER_PLAYER;
import static se.eris.rrpg.remoterpg.service.BoardValidation.MAX_WALLS_PER_MAP;

/** The limits of what a map holds, as every command that adds to it checks them, and who may add tokens. */
class MapRoomTests {

    private final UUID mapId = UUID.randomUUID();
    private final UUID player = UUID.randomUUID();
    private final TokenRepository tokens = mock(TokenRepository.class);
    private final MapObjectRepository objects = mock(MapObjectRepository.class);
    private final WallRepository walls = mock(WallRepository.class);
    private final NoteRepository notes = mock(NoteRepository.class);
    private final StrokeRepository strokes = mock(StrokeRepository.class);
    private final MapRoom room = new MapRoom(tokens, objects, walls, notes, strokes, mock(MapFloorRepository.class),
            TestLimits.asBuilt());

    @ParameterizedTest
    @CsvSource({"0, 1, true", "499, 1, true", "500, 1, false", "498, 3, false", "500, 0, true"})
    void tokens(long present, long more, boolean room) {
        when(tokens.countByMapId(mapId)).thenReturn(present);
        Runnable check = () -> this.room.requireTokenRoom(mapId, more);
        if (room) {
            assertThatCode(check::run).doesNotThrowAnyException();
        } else {
            refused(check::run, HttpStatus.BAD_REQUEST, "tokens");
        }
    }

    /** Some of what is on the map may be hidden from them. */
    @Test
    void aPlayerIsToldThatThereIsNoRoom_notHowMuchThereIs() {
        when(tokens.countByMapId(mapId)).thenReturn(500L);
        when(objects.countLightsOnMap(mapId)).thenReturn(500L);
        MapRoom told = room.askedBy(new ParticipantPrincipal(player, UUID.randomUUID(), Role.PLAYER));

        assertThat(refusal(() -> told.requireTokenRoom(mapId, 1))).isEqualTo("This map can have no more tokens");
        assertThat(refusal(() -> told.requireLightRoom(mapId, 1, 0))).isEqualTo("This map can have no more lights");
        when(objects.countLightsOnMap(mapId)).thenReturn(400L);
        when(objects.countDarknessOnMap(mapId)).thenReturn(100L);
        assertThat(refusal(() -> told.requireLightRoom(mapId, 1, 0))).isEqualTo("This map can have no more lights");
        when(strokes.countByMapId(mapId)).thenReturn((long) MAX_STROKES_PER_MAP);
        assertThat(refusal(() -> told.requireStrokeRoom(mapId, 1, 1)))
                .isEqualTo("This map can have no more drawings. Clear the drawing first");
        assertThatCode(() -> told.requireTokenRoom(mapId, 0)).doesNotThrowAnyException();

        MapRoom gms = room.askedBy(new ParticipantPrincipal(player, UUID.randomUUID(), Role.GM));
        assertThat(refusal(() -> gms.requireTokenRoom(mapId, 1))).startsWith("This map has 500 tokens");
    }

    private static String refusal(ThrowingCallable call) {
        return catchThrowableOfType(ResponseStatusException.class, call).getReason();
    }

    @Test
    void aPlayersOwnTokens() {
        when(tokens.countByMapIdAndOwnerParticipantId(mapId, player)).thenReturn((long) MAX_TOKENS_PER_PLAYER - 1);

        assertThatCode(() -> room.requirePlayerTokenRoom(mapId, player, 1)).doesNotThrowAnyException();
        refused(() -> room.requirePlayerTokenRoom(mapId, player, 2),
                HttpStatus.BAD_REQUEST, "You have 9 tokens on this map and can have at most " + MAX_TOKENS_PER_PLAYER);
    }

    @Test
    void objectsWallsAndNotes() {
        when(objects.countByMapId(mapId)).thenReturn((long) MAX_OBJECTS_PER_MAP);
        when(walls.countLinesByMapId(mapId)).thenReturn((long) MAX_WALLS_PER_MAP - 2);
        when(notes.countByMapId(mapId)).thenReturn((long) MAX_NOTES_PER_MAP - 1);

        refused(() -> room.requireObjectRoom(mapId, 1), HttpStatus.BAD_REQUEST, "objects, the most it can have");
        assertThatCode(() -> room.requireObjectRoom(mapId, 0)).doesNotThrowAnyException();
        assertThatCode(() -> room.requireWallRoom(mapId, 2)).doesNotThrowAnyException();
        refused(() -> room.requireWallRoom(mapId, 3), HttpStatus.BAD_REQUEST,
                "This map has 1998 walls and can have at most 2000");
        assertThatCode(() -> room.requireNoteRoom(mapId, 1)).doesNotThrowAnyException();
        refused(() -> room.requireNoteRoom(mapId, 2), HttpStatus.BAD_REQUEST, "at most 200");
    }

    @Test
    void drawings_andThosePlayersDrew() {
        when(strokes.countByMapId(mapId)).thenReturn((long) MAX_STROKES_PER_MAP - 1);
        when(strokes.countByMapIdAndPlayerDrawnTrue(mapId)).thenReturn((long) MAX_PLAYER_STROKES_PER_MAP);

        assertThatCode(() -> room.requireStrokeRoom(mapId, 1, 0)).doesNotThrowAnyException();
        refused(() -> room.requireStrokeRoom(mapId, 2, 0),
                HttpStatus.BAD_REQUEST,
                "drawings and can have at most 5000, so 2 more are too many. Clear the drawing first");
        refused(() -> room.requireStrokeRoom(mapId, 1, 1),
                HttpStatus.BAD_REQUEST, "drawings by players, the most it can have. Clear them first");
        assertThatCode(() -> room.requireStrokeRoom(mapId, -1, -1)).as("fewer than before").doesNotThrowAnyException();
    }

    /** What {@link BoardAccess} decides about tokens, which the room checks go with. */
    @Nested
    class Access {

        private final GameSessionRepository sessions = mock(GameSessionRepository.class);
        private final BoardAccess access = new BoardAccess(mock(ParticipantRepository.class), sessions,
                mock(GameMapRepository.class), mock(KnownPictures.class));
        private final GameSession session = new GameSession("Campaign", "JOIN");
        private final ParticipantPrincipal actor = new ParticipantPrincipal(player, session.getId(), Role.PLAYER);

        @Test
        void playersAddTokensOnlyWhenTheGameMasterLetsThem() {
            when(sessions.findById(session.getId())).thenReturn(Optional.of(session));
            session.setRules(session.getRules().withPlayersAddTokens(true));
            assertThatCode(() -> access.requirePlayersAddTokens(session.getId())).doesNotThrowAnyException();

            session.setRules(session.getRules().withPlayersAddTokens(false));
            refused(() -> access.requirePlayersAddTokens(session.getId()), HttpStatus.FORBIDDEN,
                    "The game master has not allowed players to add tokens");
            // No such campaign: refused as one whose GM does not let players add tokens.
            refused(() -> access.requirePlayersAddTokens(UUID.randomUUID()),
                    HttpStatus.FORBIDDEN, "not allowed players to add tokens");
        }

        @Test
        void aPlayerControlsTheirOwnPcs() {
            Token mine = new Token(session.getId(), mapId, TokenType.PC, "Hero", 0, 0, "#ffffff", player, null);
            Token theirs = new Token(session.getId(), mapId, TokenType.PC, "Rival", 0, 0, "#ffffff",
                    UUID.randomUUID(), null);
            Token nobodys = new Token(session.getId(), mapId, TokenType.PC, "Spare", 0, 0, "#ffffff", null, null);

            assertThat(BoardAccess.controls(actor, mine)).isTrue();
            assertThat(BoardAccess.controls(actor, theirs)).isFalse();
            assertThat(BoardAccess.controls(actor, nobodys)).isFalse();
        }
    }

    @Test
    void whatWasThereBeforeALimitWasLoweredHasTheRoomTheCodeHas() {
        Limits lowered = TestLimits.asBuilt();
        lowered.change(Map.of(Limit.NOTES_PER_MAP, 5L));
        MapRoom now = new MapRoom(tokens, objects, walls, notes, strokes, mock(MapFloorRepository.class), lowered);
        when(notes.countByMapId(mapId)).thenReturn(5L);

        refused(() -> now.requireNoteRoom(mapId, 1), HttpStatus.BAD_REQUEST, "5 notes, the most it can have");
        assertThatCode(() -> now.forWhatWasThere().requireNoteRoom(mapId, 195)).doesNotThrowAnyException();
        refused(() -> now.forWhatWasThere().requireNoteRoom(mapId, 196), HttpStatus.BAD_REQUEST, "at most 200");
    }

    /** What the map has, what is to come to it, and how a refusal reads, empty for none. */
    @ParameterizedTest
    @CsvSource({"499, 0, 1, 0, ''", "500, 0, 1, 0, 'This map has 500 lights, the most it can have'",
            "0, 500, 0, 1, 'This map has 500 areas of darkness, the most it can have'",
            "99, 100, 1, 0, ''", "100, 100, 1, 0, 'This map has 100 lights and 100 areas of darkness. Remove some'",
            "1, 500, 0, 0, ''", "20, 499, 1, 0, 'Remove some of either'",
            // Over already: what does not make it more passes
            "400, 400, 0, 0, ''", "400, 0, 1, 0, ''", "400, 400, -1, 1, ''", "400, 400, -1, 0, ''",
            "400, 200, -1, 1, 'Remove some of either'"})
    void lightsAndDarkness(long lights, long darkness, int moreLights, int moreDarkness, String refusal) {
        when(tokens.countLightsOnMap(mapId)).thenReturn(lights / 2);
        when(objects.countLightsOnMap(mapId)).thenReturn(lights - lights / 2);
        when(objects.countDarknessOnMap(mapId)).thenReturn(darkness);

        if (refusal.isEmpty()) {
            assertThatCode(() -> room.requireLightRoom(mapId, moreLights, moreDarkness)).doesNotThrowAnyException();
        } else {
            refused(() -> room.requireLightRoom(mapId, moreLights, moreDarkness), HttpStatus.BAD_REQUEST, refusal);
        }
    }

    @ParameterizedTest
    @CsvSource({"0, 6, 6", "0, 20, 20", "0, 21, 20", "15, 6, 5", "20, 6, 0", "30, 6, 0", "0, 0, 0"})
    void aPartysOwnLightsAreLetIn_upToTheMostAPartyHas(long present, long coming, int letIn) {
        assertThat(MapRoom.partyLights(present, coming)).isEqualTo(letIn);
    }

    @ParameterizedTest
    @CsvSource({"0, 0, 500", "10, 0, 490", "10, 100, 90", "200, 100, 0", "0, 20, 500"})
    void anImportAddsAsManyLightsAsThereIsRoomFor(long lights, long darkness, long room) {
        when(objects.countLightsOnMap(mapId)).thenReturn(lights);
        when(objects.countDarknessOnMap(mapId)).thenReturn(darkness);

        assertThat(this.room.lightRoom(mapId, List.of())).isEqualTo(room);
    }
}
