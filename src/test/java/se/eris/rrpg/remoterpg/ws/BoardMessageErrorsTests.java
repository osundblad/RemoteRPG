package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.messaging.converter.MessageConversionException;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.TestcontainersConfiguration;
import se.eris.rrpg.remoterpg.dto.ErrorMessage;

import static org.assertj.core.api.Assertions.assertThat;

/** What a tab is told when its board command fails: whose fault it was, by the status, as over HTTP. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class BoardMessageErrorsTests {

    @Autowired
    BoardMessageController controller;

    @Test
    void aRefusedCommandKeepsItsStatusAndReason() {
        assertThat(controller.onRejected(new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the GM")))
                .isEqualTo(new ErrorMessage(403, "Only the GM"));
    }

    @Test
    void aCommandThatCannotBeReadIsTheClientsMistake() {
        assertThat(controller.onMalformed(new MessageConversionException("no JSON")))
                .isEqualTo(new ErrorMessage(400, "Invalid command"));
    }

    @Test
    void anythingElseIsTheServersFault() {
        assertThat(controller.onError(new IllegalStateException("the database is gone")))
                .isEqualTo(new ErrorMessage(500, BoardMessageController.SERVER_FAULT));
    }
}
