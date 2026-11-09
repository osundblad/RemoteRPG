package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.CampaignStat;

import java.util.List;
import java.util.UUID;

public interface CampaignStatRepository extends JpaRepository<CampaignStat, UUID> {

    List<CampaignStat> findBySessionIdOrderBySortOrder(UUID sessionId);
}
