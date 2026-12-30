package se.eris.rrpg.remoterpg.ws;

import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.TableRefreshes;
import se.eris.rrpg.remoterpg.service.WeaponsNotWorkedOut;

/** Has a campaign's sheets sent once more when a new token's weapons were not worked out in time. */
@Component
class WeaponsWorkedOutLater {

    private final TableRefreshes refreshes;
    private final CharacterSheets sheets;
    private final BoardEventPublisher publisher;

    WeaponsWorkedOutLater(TableRefreshes refreshes, CharacterSheets sheets, BoardEventPublisher publisher) {
        this.refreshes = refreshes;
        this.sheets = sheets;
        this.publisher = publisher;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    void onWeaponsNotWorkedOut(WeaponsNotWorkedOut event) {
        refreshes.again(sheets, publisher::publishSheet).accept(event.sessionId());
    }
}
