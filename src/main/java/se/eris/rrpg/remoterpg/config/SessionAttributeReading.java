package se.eris.rrpg.remoterpg.config;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.core.ConfigurableObjectInputStream;
import org.springframework.core.convert.converter.Converter;
import org.springframework.core.serializer.support.SerializationFailedException;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InvalidClassException;
import java.io.ObjectInputFilter;
import java.io.ObjectInputStream;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.util.ArrayList;
import java.util.Collection;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Reads an HTTP session's attribute from the database, where Spring Session JDBC keeps it as Java serialization,
 * through a filter: only the kinds the app's sessions hold (plain Java values and collections, Spring Security's
 * sign-in objects, the app's own records) are made, at most 16 levels deep and 10,000 objects (a sign-in's are under 12
 * deep), and none whose hashing would take long ({@link Weighing}). The rows come from the app only (a restore leaves them
 * out), so this guards against a row written some other way, which unfiltered reading would let make any class the
 * server has, with its side effects. An attribute the filter refuses reads as none, so its browser is signed out
 * rather than every request of it failing until the session runs out.
 */
@Slf4j
final class SessionAttributeReading implements Converter<byte @NonNull [], @Nullable Object> {

    /**
     * What may be made: java.lang, java.util (collections, Locale, UUID), java.time and java.math values, Spring
     * Security's and the app's own types. java.net (a URL looks its host up when hashed), java.rmi, javax and the rest
     * are not: an OpenID token's issuer is kept as text ({@code SignIns.google}).
     */
    static final ObjectInputFilter FILTER = ObjectInputFilter.Config.createFilter(
            "maxdepth=16;maxrefs=10000;maxarray=10000;maxbytes=1048576;"
                    + "java.lang.*;java.util.*;java.time.*;java.math.*;"
                    + "org.springframework.security.**;se.eris.rrpg.remoterpg.**;!*");

    /**
     * The most an object read may weigh ({@link Weighing}): far above a sign-in's (a few hundred), far below what takes
     * a noticeable time to hash.
     */
    static final long MAX_WEIGHT = 20_000;

    private final ClassLoader classLoader;

    /** Reads with the class loader the app's own classes come from (devtools' own in development). */
    SessionAttributeReading(ClassLoader classLoader) {
        this.classLoader = classLoader;
    }

    @Override
    public @Nullable Object convert(byte @NonNull [] bytes) {
        try (ObjectInputStream in = new Weighing(new ByteArrayInputStream(bytes), classLoader)) {
            in.setObjectInputFilter(FILTER);
            return in.readObject();
        } catch (InvalidClassException refused) {
            log.warn("A session attribute was refused, so it reads as none: {}", refused.getMessage());
            return null;
        } catch (IOException | ClassNotFoundException e) {
            throw new SerializationFailedException("A session attribute could not be read", e);
        }
    }

    /**
     * Weighs each object as it is finished, before what holds it can hash it: one, and what it holds, counted again for
     * each holder (as hashing a set or map counts what it holds every time it is hashed, so a set shared by many sets
     * many times). The filter's limits do not see this: sets nested a few to a level, each holding all of the level
     * below, are a hundred objects that take hours to hash. One heavier than {@link #MAX_WEIGHT} is refused at once.
     */
    static final class Weighing extends ConfigurableObjectInputStream {

        /** The fields an object of each of the app's and Spring Security's classes holds others by. */
        private static final Map<Class<?>, List<Field>> FIELDS = new ConcurrentHashMap<>();

        private final IdentityHashMap<Object, Long> weights = new IdentityHashMap<>();

        Weighing(InputStream in, ClassLoader classLoader) throws IOException {
            super(in, classLoader);
            enableResolveObject(true);
        }

        @Override
        protected Object resolveObject(Object object) throws IOException {
            long weight = weigh(object);
            if (weight > MAX_WEIGHT) {
                throw new InvalidClassException(object.getClass().getName(), "weighs more than " + MAX_WEIGHT);
            }
            weights.put(object, weight);
            return object;
        }

        /** One, and the weight of each thing it holds (a collection's elements, a map's keys and values, fields). */
        private long weigh(Object object) {
            long weight = 1;
            if (object instanceof Collection<?> elements) {
                for (Object element : elements) {
                    weight = capped(weight + weightOf(element));
                }
            } else if (object instanceof Map<?, ?> map) {
                for (Map.Entry<?, ?> entry : map.entrySet()) {
                    weight = capped(weight + weightOf(entry.getKey()) + weightOf(entry.getValue()));
                }
            } else if (object instanceof Object[] array) {
                for (Object element : array) {
                    weight = capped(weight + weightOf(element));
                }
            } else if (!object.getClass().getName().startsWith("java.")) {
                // The app's and Spring Security's objects hash what their fields hold (the JDK's that pass are values)
                for (Field field : fieldsOf(object.getClass())) {
                    Object held;
                    try {
                        held = field.get(object);
                    } catch (IllegalAccessException unreadable) {
                        held = null;
                    }
                    weight = capped(weight + weightOf(held));
                }
            }
            return weight;
        }

        /** The weight, at most one more than the most there may be, so that adding never overflows. */
        private static long capped(long weight) {
            return Math.min(weight, MAX_WEIGHT + 1);
        }

        /** What a thing held weighs: as it was weighed when finished, one for one not finished yet, none for null. */
        private long weightOf(@Nullable Object held) {
            return held == null ? 0 : weights.getOrDefault(held, 1L);
        }

        /** The fields of the class and the classes above it that hold an object (not static, not primitive). */
        private static List<Field> fieldsOf(Class<?> type) {
            return FIELDS.computeIfAbsent(type, t -> {
                List<Field> fields = new ArrayList<>();
                for (Class<?> c = t; c != null && c != Object.class; c = c.getSuperclass()) {
                    for (Field field : c.getDeclaredFields()) {
                        if (!Modifier.isStatic(field.getModifiers()) && !field.getType().isPrimitive()
                                && field.trySetAccessible()) {
                            fields.add(field);
                        }
                    }
                }
                return List.copyOf(fields);
            });
        }
    }
}
