package se.eris.rrpg.remoterpg.config;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.core.ConfigurableObjectInputStream;
import org.springframework.core.convert.converter.Converter;
import org.springframework.core.serializer.support.SerializationFailedException;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InvalidClassException;
import java.io.ObjectInputFilter;
import java.io.ObjectInputStream;

/**
 * Reads an HTTP session's attribute from the database, where Spring Session JDBC keeps it as Java serialization,
 * through a filter: only the kinds the app's sessions hold (plain Java values and collections, Spring Security's sign-in
 * objects, the app's own records) are made, at most 16 levels deep and 10,000 objects (a sign-in's are under 10 deep).
 * The rows come from the app only (a restore leaves them out), so this guards against a row written some other way,
 * which unfiltered reading would let make any class the server has, with its side effects. An attribute the filter refuses reads as none, so its browser is signed out
 * rather than every request of it failing until the session runs out.
 */
@Slf4j
final class SessionAttributeReading implements Converter<byte @NonNull [], @Nullable Object> {

    /**
     * What may be made: java.lang, java.util (collections, Locale, UUID), java.time and java.math values, java.net.URL
     * (an OpenID token's issuer), Spring Security's and the app's own types. java.rmi, javax and the rest are not.
     */
    static final ObjectInputFilter FILTER = ObjectInputFilter.Config.createFilter(
            "maxdepth=16;maxrefs=10000;maxarray=10000;maxbytes=1048576;"
                    + "java.lang.*;java.util.*;java.time.*;java.math.*;java.net.URL;"
                    + "org.springframework.security.**;se.eris.rrpg.remoterpg.**;!*");

    private final ClassLoader classLoader;

    /** Reads with the class loader the app's own classes come from (devtools' own in development). */
    SessionAttributeReading(ClassLoader classLoader) {
        this.classLoader = classLoader;
    }

    @Override
    public @Nullable Object convert(byte @NonNull [] bytes) {
        try (ObjectInputStream in = new ConfigurableObjectInputStream(new ByteArrayInputStream(bytes), classLoader)) {
            in.setObjectInputFilter(FILTER);
            return in.readObject();
        } catch (InvalidClassException refused) {
            log.warn("A session attribute was refused, so it reads as none: {}", refused.getMessage());
            return null;
        } catch (IOException | ClassNotFoundException e) {
            throw new SerializationFailedException("A session attribute could not be read", e);
        }
    }
}
