package se.eris.rrpg.remoterpg.web;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * A handler that imports a file in one transaction, and so has one of the places of {@link
 * se.eris.rrpg.remoterpg.service.ImportPlaces} while it does, which {@link ImportPlaceInterceptor} takes for it.
 */
@Documented
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
@interface FileImport {
}
