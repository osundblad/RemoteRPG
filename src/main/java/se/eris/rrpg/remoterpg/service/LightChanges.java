package se.eris.rrpg.remoterpg.service;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;

import java.util.UUID;

/** Says that where the lights of a map shine, or what the players know of it, may have changed. */
@Component
public class LightChanges {

    /** Heard once the change is committed, see {@link LightService}. */
    public record Changed(UUID mapId) {
    }

    private final ApplicationEventPublisher events;

    public LightChanges(ApplicationEventPublisher events) {
        this.events = events;
    }

    void changed(UUID mapId) {
        events.publishEvent(new Changed(mapId));
    }
}
