package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EraseWallPartsCommand;
import se.eris.rrpg.remoterpg.dto.EraseWallPartsCommand.Part;
import se.eris.rrpg.remoterpg.dto.EraseWallPartsCommand.Span;
import se.eris.rrpg.remoterpg.repository.MapFloorRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.NoteRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** What erasing parts of walls does to the fog and the number of walls, which only shows on a full map. */
class WallCommandsTests {

    private final UUID sessionId = UUID.randomUUID();
    private final UUID mapId = UUID.randomUUID();
    private final ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.GM);
    private final WallRepository walls = mock(WallRepository.class);
    private final FogService fog = mock(FogService.class);
    private final WallCommands commands =
            new WallCommands(mock(BoardAccess.class), walls, fog, mock(UndoStash.class), new MapRoom(
                    mock(TokenRepository.class), mock(MapObjectRepository.class), walls, mock(NoteRepository.class),
                    mock(StrokeRepository.class), mock(MapFloorRepository.class), TestLimits.asBuilt()));

    @BeforeEach
    void setUp() {
        when(walls.save(any())).thenAnswer(call -> call.getArgument(0));
        when(fog.wallsRemoved(any(), any())).thenAnswer(call -> call.<Collection<Wall>>getArgument(1).stream()
                .map(wall -> BoardEvent.wallRemoved(mapId, wall.getId())).toList());
    }

    private Part halfOf(Wall wall, double from) {
        return new Part(wall.getId(), List.of(new Span(from, from + 0.25)));
    }

    private Wall wall() {
        Wall wall = new Wall(sessionId, mapId, 0, 0, 400, 0, WallKind.WALL);
        when(walls.findByIdAndMapId(wall.getId(), mapId)).thenReturn(Optional.of(wall));
        return wall;
    }

    @Test
    void theFogIsWorkedOutOnceForSeveralWalls() {
        EraseWallPartsCommand cmd = Dtos.eraseWallParts(List.of(halfOf(wall(), 0), halfOf(wall(), 0.5)));

        assertThat(commands.eraseWallParts(gm, sessionId, mapId, cmd)).hasSize(5);

        verify(fog, times(1)).autoRecalculate(mapId);
    }

    @Test
    void theFogIsLeftAloneWhenTheWallsAreGone() {
        Part gone = new Part(UUID.randomUUID(), List.of(new Span(0, 1)));

        assertThat(commands.eraseWallParts(gm, sessionId, mapId, Dtos.eraseWallParts(List.of(gone)))).isEmpty();

        verify(fog, never()).autoRecalculate(any());
    }

    @Test
    void aFullMapTakesNoMorePiecesButWallsCanStillBeShortened() {
        when(walls.countLinesByMapId(mapId)).thenReturn((long) BoardValidation.MAX_WALLS_PER_MAP);
        EraseWallPartsCommand middle = Dtos.eraseWallParts(List.of(halfOf(wall(), 0.5)));
        EraseWallPartsCommand end = Dtos.eraseWallParts(List.of(halfOf(wall(), 0.75)));

        refused(() -> commands.eraseWallParts(gm, sessionId, mapId, middle), HttpStatus.BAD_REQUEST, "too many pieces");
        verify(walls, never()).delete(any());

        assertThat(commands.eraseWallParts(gm, sessionId, mapId, end)).hasSize(2);
    }

    /** Erasing the stretch between two crossings leaves a piece on either side: one wall more. */
    @Test
    void aFullMapTakesNoMorePieces_whenAStretchBetweenCrossingsIsErased() {
        when(walls.countLinesByMapId(mapId)).thenReturn((long) BoardValidation.MAX_WALLS_PER_MAP);
        Wall wall = wall();
        Wall left = new Wall(sessionId, mapId, 100, -50, 100, 50, WallKind.WALL);
        Wall right = new Wall(sessionId, mapId, 300, -50, 300, 50, WallKind.WALL);
        when(walls.findByMapIdOrderByCreatedAt(mapId)).thenReturn(List.of(wall, left, right));

        refused(() -> commands.eraseWallPiece(gm, sessionId, mapId,
                Dtos.eraseWallPiece(wall.getId(), 200, 0)), HttpStatus.BAD_REQUEST, "too many pieces");
        verify(walls, never()).delete(any());

        assertThat(commands.eraseWallPiece(gm, sessionId, mapId, Dtos.eraseWallPiece(wall.getId(), 50, 0)))
                .hasSize(2);
    }
}
