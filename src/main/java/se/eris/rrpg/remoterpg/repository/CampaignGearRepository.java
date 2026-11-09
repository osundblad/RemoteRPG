package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.CampaignGear;

import java.util.List;
import java.util.UUID;

public interface CampaignGearRepository extends JpaRepository<CampaignGear, UUID> {

    List<CampaignGear> findBySessionIdOrderBySortOrder(UUID sessionId);
}
