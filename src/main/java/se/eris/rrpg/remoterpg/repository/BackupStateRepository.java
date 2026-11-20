package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.BackupState;

public interface BackupStateRepository extends JpaRepository<BackupState, Integer> {
}
