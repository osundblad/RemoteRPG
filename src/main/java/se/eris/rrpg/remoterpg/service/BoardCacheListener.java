package se.eris.rrpg.remoterpg.service;

import jakarta.annotation.PostConstruct;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.engine.spi.SessionFactoryImplementor;
import org.hibernate.event.service.spi.EventListenerRegistry;
import org.hibernate.event.spi.AbstractCollectionEvent;
import org.hibernate.event.spi.EventType;
import org.hibernate.event.spi.PostCollectionRecreateEventListener;
import org.hibernate.event.spi.PostCollectionRemoveEventListener;
import org.hibernate.event.spi.PostCollectionUpdateEventListener;
import org.hibernate.event.spi.PostDeleteEvent;
import org.hibernate.event.spi.PostDeleteEventListener;
import org.hibernate.event.spi.PostInsertEvent;
import org.hibernate.event.spi.PostInsertEventListener;
import org.hibernate.event.spi.PostUpdateEvent;
import org.hibernate.event.spi.PostUpdateEventListener;
import org.hibernate.persister.entity.EntityPersister;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.Wall;

/**
 * Tells the board caches of every change Hibernate writes: the {@link TokenCache} of every token written or deleted,
 * its states, wounds and weapons included (collections, which entity callbacks do not see), and of every character
 * description that changes; the {@link WallCache} and {@link ObjectCache} of every wall and object. So nothing that
 * writes them has to remember to. What the database changes by itself (cascades) is told by the code that deletes
 * (see {@link TokenCache#changed}).
 */
@Component
public class BoardCacheListener implements PostInsertEventListener, PostUpdateEventListener,
        PostDeleteEventListener, PostCollectionRecreateEventListener, PostCollectionUpdateEventListener,
        PostCollectionRemoveEventListener {

    private final TokenCache cache;
    private final WallCache walls;
    private final ObjectCache objects;
    private final EntityManagerFactory entityManagerFactory;

    public BoardCacheListener(TokenCache cache, WallCache walls, ObjectCache objects,
                              EntityManagerFactory entityManagerFactory) {
        this.cache = cache;
        this.walls = walls;
        this.objects = objects;
        this.entityManagerFactory = entityManagerFactory;
    }

    @PostConstruct
    void register() {
        EventListenerRegistry registry = entityManagerFactory.unwrap(SessionFactoryImplementor.class)
                .getServiceRegistry().requireService(EventListenerRegistry.class);
        registry.appendListeners(EventType.POST_INSERT, this);
        registry.appendListeners(EventType.POST_UPDATE, this);
        registry.appendListeners(EventType.POST_DELETE, this);
        registry.appendListeners(EventType.POST_COLLECTION_RECREATE, this);
        registry.appendListeners(EventType.POST_COLLECTION_UPDATE, this);
        registry.appendListeners(EventType.POST_COLLECTION_REMOVE, this);
    }

    @Override
    public void onPostInsert(PostInsertEvent event) {
        saved(event.getEntity());
    }

    @Override
    public void onPostUpdate(PostUpdateEvent event) {
        saved(event.getEntity());
    }

    @Override
    public void onPostDelete(PostDeleteEvent event) {
        saved(event.getEntity());
    }

    @Override
    public void onPostRecreateCollection(org.hibernate.event.spi.PostCollectionRecreateEvent event) {
        collection(event);
    }

    @Override
    public void onPostUpdateCollection(org.hibernate.event.spi.PostCollectionUpdateEvent event) {
        collection(event);
    }

    @Override
    public void onPostRemoveCollection(org.hibernate.event.spi.PostCollectionRemoveEvent event) {
        collection(event);
    }

    private void collection(AbstractCollectionEvent event) {
        if (event.getAffectedOwnerOrNull() instanceof Token token) {
            cache.changed(token.getSessionId());
        }
    }

    private void saved(Object entity) {
        switch (entity) {
            case Token token -> cache.changed(token.getSessionId());
            case Wall wall -> walls.changed(wall.getSessionId());
            case MapObject object -> objects.changed(object.getSessionId());
            case CharacterSheet sheet -> {
                // A sheet's HP, skills and gear are not in the cache; only its description is.
                if (sheet.descriptionChanged() || !sheet.getDescription().isEmpty()) {
                    cache.changed(sheet.getSessionId());
                }
            }
            default -> {
            }
        }
    }

    @Override
    public boolean requiresPostCommitHandling(EntityPersister persister) {
        return false;
    }
}
