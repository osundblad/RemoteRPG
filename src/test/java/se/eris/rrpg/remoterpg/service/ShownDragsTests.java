package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.MapDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ShownDragsTests {

    private final ShownDrags drags = new ShownDrags();
    private final UUID map = UUID.randomUUID();
    private final TokenDto token = mock(TokenDto.class);
    private final BoardEvent step;
    private final BoardEvent end;

    ShownDragsTests() {
        when(token.id()).thenReturn(UUID.randomUUID());
        step = BoardEvent.tokenMoved(map, token, false);
        end = BoardEvent.tokenPutDown(map, token, false);
    }

    @Test
    void whatEndsADragTheyWereShownIsOfATokenTheyKnew_once() {
        drags.sent(step, step);
        assertThat(drags.before(step)).isSameAs(step);
        assertThat(drags.before(end).playersKnew()).isTrue();
        assertThat(drags.before(end)).isSameAs(end);

        drags.sent(step, step);
        assertThat(drags.before(BoardEvent.tokenRemoved(map, token.id())).playersKnew()).isTrue();
        drags.sent(step, step);
        assertThat(drags.before(BoardEvent.tokenUpdated(map, token)).playersKnew()).isTrue();
        assertThat(drags.shown()).isZero();
    }

    @Test
    void aStepTheyWereNotShownIsNotNoted() {
        drags.sent(step, null);
        assertThat(drags.before(end)).isSameAs(end);
    }

    @Test
    void whatOnlyTheGmsAreToldEndsNoDrag() {
        TokenDto orc = mock(TokenDto.class);
        when(orc.id()).thenReturn(UUID.randomUUID());
        BoardEvent moving = BoardEvent.tokenMoved(map, orc, false);
        drags.sent(moving, moving);

        drags.before(BoardEvent.tokenUpdatedForGms(map, orc));

        assertThat(drags.shown()).isOne();
    }

    @Test
    void anObjectsDragIsNotedAsATokensIs() {
        MapObjectDto crate = mock(MapObjectDto.class);
        when(crate.id()).thenReturn(UUID.randomUUID());
        BoardEvent moving = BoardEvent.objectMoved(map, crate, false);

        for (BoardEvent last : List.of(BoardEvent.objectPutDown(map, crate, false),
                BoardEvent.objectUpdated(map, crate, false), BoardEvent.objectRemoved(map, crate.id()))) {
            drags.sent(moving, moving);
            assertThat(drags.before(moving)).isSameAs(moving);
            assertThat(drags.before(last).playersKnew()).isTrue();
            assertThat(drags.before(last)).isSameAs(last);
        }
        drags.sent(moving, moving);
        drags.forget(List.of(UUID.randomUUID()));
        assertThat(drags.shown()).isOne();
        drags.forget(List.of(map));
        assertThat(drags.shown()).isZero();
    }

    @Test
    void theMapsAreForgottenWhenItIsHiddenOrDeleted() {
        MapDto shown = mock(MapDto.class);
        when(shown.id()).thenReturn(map);
        when(shown.revealed()).thenReturn(true);
        drags.sent(step, step);
        drags.sent(BoardEvent.mapRemoved(UUID.randomUUID(), true), null);
        drags.sent(BoardEvent.mapUpdated(shown), null);
        assertThat(drags.shown()).isOne();
        MapDto hidden = mock(MapDto.class);
        when(hidden.id()).thenReturn(map);
        drags.sent(BoardEvent.mapHidden(hidden), null);
        assertThat(drags.shown()).isZero();
        drags.sent(step, step);
        drags.sent(BoardEvent.mapRemoved(map, true), null);
        assertThat(drags.shown()).isZero();
    }
}
