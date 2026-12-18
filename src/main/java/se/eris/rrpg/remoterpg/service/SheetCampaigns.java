package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.HitLocation;
import se.eris.rrpg.remoterpg.repository.CampaignStatRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.HitLocationRepository;
import se.eris.rrpg.remoterpg.repository.HitLocationTableRepository;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Component;

/** Loads what a campaign's character sheets are read against (see {@link SheetCampaign}). */
@Component
public class SheetCampaigns {

    private final GameSessionRepository sessions;
    private final CampaignStatRepository stats;
    private final HitLocationTableRepository tables;
    private final HitLocationRepository locations;

    public SheetCampaigns(GameSessionRepository sessions, CampaignStatRepository stats,
                          HitLocationTableRepository tables, HitLocationRepository locations) {
        this.sessions = sessions;
        this.stats = stats;
        this.tables = tables;
        this.locations = locations;
    }

    /** The campaign's rules, stats and hit location tables as they are now. */
    @NonNull SheetCampaign load(UUID sessionId) {
        GameSession session = sessions.require(sessionId);
        return new SheetCampaign(session, stats.findBySessionIdOrderBySortOrder(sessionId), tables(sessionId));
    }

    private SheetCampaign.@NonNull Tables tables(UUID sessionId) {
        Map<UUID, List<HitLocation>> byTable = new HashMap<>();
        for (HitLocation location : locations.findBySessionIdOrderBySortOrder(sessionId)) {
            byTable.computeIfAbsent(location.getTableId(), _ -> new ArrayList<>()).add(location);
        }
        return new SheetCampaign.Tables(tables.findBySessionIdOrderBySortOrder(sessionId), byTable);
    }
}
