package se.eris.rrpg.remoterpg.service;

import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.util.unit.DataSize;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.repository.BackgroundDesignRepository;
import se.eris.rrpg.remoterpg.repository.CampaignStateRepository;
import se.eris.rrpg.remoterpg.repository.CampaignCreatureRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.HandoutRepository;
import se.eris.rrpg.remoterpg.repository.ImageDataRepository;
import se.eris.rrpg.remoterpg.repository.MapFloorRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.NoteRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.TravelMapRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.TestPlayState;

import java.time.Clock;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.when;

/**
 * What an undo can no longer put back is forgotten after the commit while the transaction still holds the campaign's
 * turn: in between, another command of the campaign could otherwise put it back (a floor with a texture just deleted,
 * or a deletion put back a second time).
 */
class UndoForgettingTests {

    private final GameSession session = new GameSession("Campaign", "JOIN");
    private final UUID campaign = session.getId();
    private final GameMap map = new GameMap(campaign, "Map", 0, true);
    private final ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), campaign, Role.GM);
    private final TestPlayState play = new TestPlayState();
    private final UndoStash stash = spy(new UndoStash(Duration.ofMinutes(30), 50, Clock.systemUTC()));
    /** For each forgetting, whether another thread found the campaign's turn taken meanwhile. */
    private final List<Boolean> turnHeld = new ArrayList<>();

    UndoForgettingTests() {
        doAnswer(call -> {
            turnHeld.add(turnTakenByAnother());
            return call.callRealMethod();
        }).when(stash).forgetImage(any(), any());
        doAnswer(call -> {
            turnHeld.add(turnTakenByAnother());
            return call.callRealMethod();
        }).when(stash).forget(any(), any());
    }

    /** The limits of the maps, over the campaign in memory. */
    private MapRoom room() {
        return new MapRoom(new TokenRepository(play.state()), new MapObjectRepository(play.state()),
                new WallRepository(play.state()), new NoteRepository(play.state()), new StrokeRepository(play.state()),
                new MapFloorRepository(play.state()), TestLimits.asBuilt());
    }

    /** Whether another thread finds the campaign's turn taken (it takes and gives it back when it is free). */
    private boolean turnTakenByAnother() {
        return CompletableFuture.supplyAsync(() -> {
            if (play.order().tryLock(campaign)) {
                play.order().unlock(campaign);
                return false;
            }
            return true;
        }).join();
    }

    @Test
    void deletingATexture_forgetsTheDeletedFloorsWithItWhileTheTurnIsHeld() {
        play.campaign(campaign, session, map);
        StoredImageRepository images = mock(StoredImageRepository.class);
        StoredImage texture = new StoredImage(campaign, "Stone", ImageType.FLOOR, "image/png");
        when(images.findByIdAndSessionId(texture.getId(), campaign)).thenReturn(Optional.of(texture));
        GameMapRepository maps = new GameMapRepository(play.state(), mock(JdbcTemplate.class));
        GameSessionRepository sessions = new GameSessionRepository(play.state(), mock(JdbcTemplate.class));
        ImageReferences references = new ImageReferences(maps, new TokenRepository(play.state()),
                new MapObjectRepository(play.state()), new MapFloorRepository(play.state()),
                mock(BackgroundDesignRepository.class), sessions, new HandoutRepository(play.state()),
                mock(HandoutCommands.class), new CampaignCreatureRepository(play.state()),
                new TravelMapRepository(play.state()), new KnownPictures(images), new TokenCache(play.state()),
                mock(PartyPlayers.class));
        ImageService imageService = new ImageService(images, mock(ImageDataRepository.class), references, stash,
                play.state(), maps, sessions, DataSize.ofGigabytes(1), mock(EntityManager.class),
                new KnownPictures(images), TestLimits.asBuilt(), new PicturesGiven(), mock(FogService.class));
        FloorCommands floors = new FloorCommands(mock(BoardAccess.class), new MapFloorRepository(play.state()), images,
                imageService, stash, room(), mock(FogService.class), TestLimits.asBuilt());

        play.inTransaction(() -> {
            floors.deleteTexture(gm, campaign, texture.getId());
            assertThat(turnHeld).as("not before the commit").isEmpty();
        });

        assertThat(turnHeld).containsExactly(true);
    }

    @Test
    void puttingBack_forgetsWhatWasPutBackWhileTheTurnIsHeld() {
        Note note = new Note(UUID.randomUUID(), campaign, map.getId(), "Trap", 70, 70);
        play.campaign(campaign, session, map);
        UUID undoId = UUID.randomUUID();
        stash.keep(undoId, gm, campaign, map.getId(), kept -> kept.notes.add(note));
        UndoService undo = undoService();

        play.inTransaction(() -> {
            assertThat(undo.restore(gm, campaign, new RestoreCommand(undoId))).hasSize(1);
            assertThat(turnHeld).as("not before the commit").isEmpty();
        });

        assertThat(turnHeld).containsExactly(true);
        assertThat(new NoteRepository(play.state()).existsById(note.getId())).isTrue();
    }

    /** It would never be forgotten for its age or its size otherwise. */
    @Test
    void anUndoThatFailsLeavesWhatIsKeptToBeForgottenAsBefore() {
        Note note = new Note(UUID.randomUUID(), campaign, map.getId(), "Trap", 70, 70);
        play.campaign(campaign, session, map);
        UUID undoId = UUID.randomUUID();
        stash.keep(undoId, gm, campaign, map.getId(), kept -> kept.notes.add(note));
        UndoStash.Deleted kept = stash.peek(undoId, campaign, gm.participantId());
        UndoService undo = undoService();

        assertThatThrownBy(() -> play.inTransaction(() -> {
            undo.restore(gm, campaign, new RestoreCommand(undoId));
            assertThat(kept.takenUp).isEqualTo(1);
            throw new IllegalStateException("The database refused it");
        })).hasMessageContaining("refused");

        assertThat(kept.takenUp).isZero();
        assertThat(stash.peek(undoId, campaign, gm.participantId())).isSameAs(kept);
    }

    private UndoService undoService() {
        PartyPlayers partyPlayers = mock(PartyPlayers.class);
        when(partyPlayers.news(any(), any())).thenReturn(() -> {
        });
        return new UndoService(mock(BoardAccess.class), new TokenRepository(play.state()),
                new StrokeRepository(play.state()), new WallRepository(play.state()), new NoteRepository(play.state()),
                new MapObjectRepository(play.state()), new MapFloorRepository(play.state()), mock(FogService.class),
                mock(CharacterSheets.class), new CampaignStateRepository(play.state()),
                new ParticipantRepository(play.state()), stash, new TokenCache(play.state()), play.state(), room(),
                mock(HandoutCommands.class), mock(ClockCommands.class),
                mock(StairsCommands.class), mock(StairsTags.class), partyPlayers, mock(TravelParties.class));
    }
}
