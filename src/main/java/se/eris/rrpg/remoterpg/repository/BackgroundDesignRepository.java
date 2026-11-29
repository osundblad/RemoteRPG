package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.BackgroundDesign;

import java.util.UUID;

/** The maps' background designs, by map id. */
public interface BackgroundDesignRepository extends JpaRepository<BackgroundDesign, UUID> {
}
