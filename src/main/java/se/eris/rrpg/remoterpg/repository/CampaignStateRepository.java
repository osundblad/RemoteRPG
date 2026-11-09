package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.CampaignState;

import java.util.List;
import java.util.UUID;

public interface CampaignStateRepository extends JpaRepository<CampaignState, UUID> {

    List<CampaignState> findBySessionIdOrderBySortOrder(UUID sessionId);
}
