package se.eris.rrpg.remoterpg.generator.engine;

import se.eris.rrpg.remoterpg.generator.engine.table.TableEntryBase;
import se.eris.rrpg.remoterpg.generator.engine.table.weight.WeightTableEntry;

import java.util.HashMap;
import java.util.Map;

/** How often each limit has been used during one roll. */
public class UsedLimits {

    private final Map<String, Integer> limitCounter = new HashMap<>();

    public boolean isUnavailable(WeightTableEntry tableEntry) {
        return tableEntry.getLimits().asList().stream()
                .anyMatch(l -> limitCounter.getOrDefault(l.key(), 0) >= l.limit());
    }

    public void addUse(TableEntryBase entry) {
        entry.getLimits().asList().forEach(l -> limitCounter.merge(l.key(), 1, Integer::sum));
    }
}
