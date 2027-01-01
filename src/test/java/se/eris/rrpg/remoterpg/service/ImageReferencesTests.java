package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.repository.BackgroundDesignRepository;
import se.eris.rrpg.remoterpg.repository.CampaignCreatureRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.HandoutRepository;
import se.eris.rrpg.remoterpg.repository.MapFloorRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.TravelMapRepository;
import se.eris.rrpg.remoterpg.store.TestPlayState;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;

/** What it costs to point a campaign's things at another picture, and what it tells of them. */
class ImageReferencesTests {

    private final UUID before = UUID.randomUUID();
    private final UUID after = UUID.randomUUID();

    /** Reading one after a change costs as much as reading all. */
    @Test
    void manyTokensWithANewPictureAreReadOnce() {
        int count = 50;
        GameSession session = new GameSession("The mines", "ABC123");
        UUID campaign = session.getId();
        GameMap map = new GameMap(campaign, "Map", 0, true);
        List<Object> entities = new ArrayList<>(List.of(session, map));
        for (int i = 0; i < count; i++) {
            entities.add(new Token(campaign, map.getId(), TokenType.NPC, "Rat " + i, 70, 70, "#777777", null, before));
        }
        TestPlayState play = new TestPlayState().campaign(campaign, entities.toArray());
        GameMapRepository maps = new GameMapRepository(play.state(), mock(JdbcTemplate.class));
        TokenCache tokenCache = spy(new TokenCache(play.state()));
        ImageReferences references = new ImageReferences(maps, new TokenRepository(play.state()),
                new MapObjectRepository(play.state()), new MapFloorRepository(play.state()),
                mock(BackgroundDesignRepository.class),
                new GameSessionRepository(play.state(), mock(JdbcTemplate.class)),
                new HandoutRepository(play.state()), mock(HandoutCommands.class),
                new CampaignCreatureRepository(play.state()), new TravelMapRepository(play.state()),
                new KnownPictures(mock(StoredImageRepository.class)), tokenCache,
                mock(PartyPlayers.class));
        List<BoardEvent> told = new ArrayList<>();

        play.inTransaction(() -> told.addAll(references.replace(campaign, Map.of(before, after))));

        assertThat(told).hasSize(count).allSatisfy(event -> {
            assertThat(event.mapId()).isEqualTo(map.getId());
            assertThat(event.token().imageId()).isEqualTo(after);
        });
        verify(tokenCache).all(campaign);
        verifyNoMoreInteractions(tokenCache);
    }
}
