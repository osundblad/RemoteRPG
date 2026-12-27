package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.messaging.converter.MessageConversionException;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.dto.ErrorMessage;
import se.eris.rrpg.remoterpg.service.LimitReachedException;
import se.eris.rrpg.remoterpg.service.RollRefusedException;
import se.eris.rrpg.remoterpg.store.DatabaseAway;

import java.sql.SQLException;
import java.sql.SQLTransientConnectionException;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** What a tab is told when its board command fails: whose fault it was, by the status, as over HTTP. */
@ApplicationTest
class BoardMessageErrorsTests {

    @Autowired
    BoardMessageController controller;

    @Test
    void aRefusedCommandKeepsItsStatusAndReason() {
        assertThat(controller.onRejected(new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the GM")))
                .isEqualTo(new ErrorMessage(403, "Only the GM"));
    }

    /** So the tab asks for the limits again: it let the command through by one that may have changed since. */
    @Test
    void aCommandRefusedForALimitSaysSo() {
        LimitReachedException refused = mock();
        when(refused.getStatusCode()).thenReturn(HttpStatus.BAD_REQUEST);
        when(refused.getReason()).thenReturn("Too long");

        assertThat(controller.onRejected(refused)).isEqualTo(new ErrorMessage(400, "Too long", false, null, true));
    }

    /** So the tab does not load the board again for it, as it does after others: also after too many changes at once. */
    @Test
    void aRollThatWasNotMadeSaysSo() {
        assertThat(controller.onRejected(new RollRefusedException(HttpStatus.TOO_MANY_REQUESTS, "Too many rolls")))
                .isEqualTo(new ErrorMessage(429, "Too many rolls", true, null, false));
        assertThat(controller.onRejected(new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many changes"))
                .rollRefused()).isFalse();
    }

    /** A tab may have several rolls under way: what waits for one is not to stop for another's refusal. */
    @Test
    void aRollThatWasNotMadeIsNamedByTheIdItsTabGaveIt() {
        UUID rollId = UUID.randomUUID();

        assertThat(controller.onRejected(new RollRefusedException(HttpStatus.BAD_REQUEST, "No dice").of(rollId)))
                .isEqualTo(new ErrorMessage(400, "No dice", true, rollId, false));
    }

    @Test
    void aCommandThatCannotBeReadIsTheClientsMistake() {
        assertThat(controller.onMalformed(new MessageConversionException("no JSON")))
                .isEqualTo(new ErrorMessage(400, "Invalid command"));
    }

    @Test
    void whileTheDatabaseIsAwayItIsToldThatNothingCanBeSaved() {
        assertThat(controller.onError(new CannotCreateTransactionException("no connection",
                new SQLTransientConnectionException("The database is away"))))
                .isEqualTo(new ErrorMessage(503, DatabaseAway.CANNOT_SAVE));
        assertThat(controller.onError(new IllegalStateException(new SQLException("broken", "08006"))))
                .as("a connection that broke: nobody knows what was saved")
                .isEqualTo(new ErrorMessage(500, BoardMessageController.SERVER_FAULT));
    }

    @Test
    void anythingElseIsTheServersFault() {
        assertThat(controller.onError(new IllegalStateException("the database is gone")))
                .isEqualTo(new ErrorMessage(500, BoardMessageController.SERVER_FAULT));
    }
}
