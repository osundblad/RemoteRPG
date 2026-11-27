package se.eris.rrpg.remoterpg;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.event.EventListener;
import se.eris.rrpg.remoterpg.service.FogChanged;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Every fog and light change published, from whichever thread (the automatic recalculations run on their own). A bean
 * of the shared context ({@link ApplicationTest}), so it holds the changes of the test classes that ran before too: a
 * test looks at those of its own campaign or map, or at those after a point it noted.
 */
@TestConfiguration(proxyBeanMethods = false)
public class FogChangeRecorder {

    /** The changes in the order they were published. */
    public final List<FogChanged> changes = new CopyOnWriteArrayList<>();

    @EventListener
    void on(FogChanged changed) {
        changes.add(changed);
    }

    /** How many changes brought a new fog of the map to the GM: its recalculations. */
    public long recalculations(UUID mapId) {
        return changes.stream().filter(c -> c.mapId().equals(mapId) && c.gm() != null).count();
    }
}
