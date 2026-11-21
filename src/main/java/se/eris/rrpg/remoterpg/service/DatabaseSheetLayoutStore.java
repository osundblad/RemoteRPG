package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;

import java.util.Optional;
import java.util.UUID;

/**
 * Keeps the sheet layouts with their campaign, in two JSON columns of its row ({@code sheet_layout} and
 * {@code sheet_panel_layout}). A save joins the transaction under way (an archive's import, a skill group's rename), so
 * it is undone with it; the campaign's other columns are left as they are ({@code GameSession} writes only what
 * changed). The layouts go when the campaign does.
 */
@Component
@Transactional
public class DatabaseSheetLayoutStore implements SheetLayoutStore {

    private final GameSessionRepository sessions;

    public DatabaseSheetLayoutStore(GameSessionRepository sessions) {
        this.sessions = sessions;
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<Layouts> find(UUID sessionId) {
        return sessions.findById(sessionId)
                .map(session -> new Layouts(session.getSheetLayout(), session.getSheetPanelLayout()))
                .filter(layouts -> !layouts.none());
    }

    @Override
    public void save(UUID sessionId, Layouts layouts) {
        sessions.findById(sessionId).ifPresent(session -> {
            session.setSheetLayout(layouts.full());
            session.setSheetPanelLayout(layouts.panel());
        });
    }

    @Override
    public void remove(UUID sessionId) {
        save(sessionId, Layouts.NONE);
    }
}
