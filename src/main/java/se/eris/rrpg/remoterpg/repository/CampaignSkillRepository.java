package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.CampaignSkill;

import java.util.List;
import java.util.UUID;

public interface CampaignSkillRepository extends JpaRepository<CampaignSkill, UUID> {

    List<CampaignSkill> findBySessionIdOrderBySortOrder(UUID sessionId);
}
