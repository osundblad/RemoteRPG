package se.eris.rrpg.remoterpg.config;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.CacheControl;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.servlet.DispatcherServlet;
import org.springframework.web.servlet.FlashMap;
import org.springframework.web.servlet.FlashMapManager;
import org.springframework.web.servlet.HandlerExceptionResolver;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistration;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerAdapter;
import org.springframework.web.servlet.mvc.support.DefaultHandlerExceptionResolver;
import se.eris.rrpg.remoterpg.web.ArrivingBodies;
import se.eris.rrpg.remoterpg.web.BodyArrivedCheck;
import se.eris.rrpg.remoterpg.web.CampaignPathCheck;
import se.eris.rrpg.remoterpg.web.GeneratorUserResolver;
import se.eris.rrpg.remoterpg.web.HttpLoginResolver;
import se.eris.rrpg.remoterpg.web.ImportPlaceInterceptor;
import se.eris.rrpg.remoterpg.web.LargeAnswers;
import se.eris.rrpg.remoterpg.web.UploadSizeCheck;
import se.eris.rrpg.remoterpg.web.UploadTurnInterceptor;

import java.time.Duration;
import java.util.List;

/**
 * Refuses a campaign's id in a path not written as one is ({@link CampaignPathCheck}), first, then a file larger than
 * is taken now ({@link UploadSizeCheck}); then has the imports wait for a place ({@link ImportPlaceInterceptor}), and
 * takes a campaign's turn for the uploads that change it (see {@link UploadTurnInterceptor}); then checks a request
 * whose body has arrived, that it still counts as it was let in ({@link BodyArrivedCheck}). Once a large answer is sent
 * it no longer counts ({@link LargeAnswers}), and a body no longer once it is handled
 * ({@link ArrivingBodies}). Gives the controllers the caller's campaign login ({@link HttpLoginResolver}) and who works
 * with table projects ({@link GeneratorUserResolver}) as parameters.
 * Leaves refused requests out of the log ({@link RefusedRequestsUnlogged}). Lets browsers keep the app's own pictures
 * ({@link #OWN_PICTURES}, {@link #OWN_PICTURE_FOLDERS}).
 */
@Configuration
class WebMvcConfig implements WebMvcConfigurer {

    /**
     * The app's own pictures, the same for everybody and behind no login: the home page's and the logos, beside the
     * app's page. Their names carry no hash of what they hold, as the scripts' do, so a browser may keep one for
     * {@link #OWN_PICTURES_FRESH} and then asks whether it still stands ({@link ContentEtags}); without this they are
     * sent with Spring Security's "no-store", as the API's answers are, and fetched whole each time a page shows them.
     */
    static final String[] OWN_PICTURES = {"/*.jpg", "/*.png", "/*.svg", "/*.ico"};

    /**
     * The folders of the app's own pictures, kept as {@link #OWN_PICTURES} are: the help page's, and the statue parts
     * the object generator draws with.
     */
    static final String[] OWN_PICTURE_FOLDERS = {"help", "statue-parts"};

    /**
     * How long a browser shows its copy of one of the app's own pictures without asking: a picture changed by a
     * deploy is seen that much later at most.
     */
    static final Duration OWN_PICTURES_FRESH = Duration.ofHours(1);

    /** Where the app's files are: the frontend's build, put there as the jar is built (see the Dockerfile). */
    private static final String APP_FILES = "classpath:/static/";

    private final CampaignPathCheck campaignPath;
    private final ImportPlaceInterceptor importPlace;
    private final UploadTurnInterceptor uploadTurn;
    private final BodyArrivedCheck bodyArrived;
    private final GeneratorUserResolver generatorUsers;
    private final UploadSizeCheck uploadSize;
    private final LargeAnswers largeAnswers;
    private final ArrivingBodies arrivingBodies;

    WebMvcConfig(CampaignPathCheck campaignPath, UploadTurnInterceptor uploadTurn, BodyArrivedCheck bodyArrived,
                 GeneratorUserResolver generatorUsers, UploadSizeCheck uploadSize,
                 ImportPlaceInterceptor importPlace, LargeAnswers largeAnswers,
                 ArrivingBodies arrivingBodies) {
        this.arrivingBodies = arrivingBodies;
        this.largeAnswers = largeAnswers;
        this.importPlace = importPlace;
        this.uploadSize = uploadSize;
        this.campaignPath = campaignPath;
        this.uploadTurn = uploadTurn;
        this.bodyArrived = bodyArrived;
        this.generatorUsers = generatorUsers;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(campaignPath).addPathPatterns("/api/**");
        registry.addInterceptor(largeAnswers).addPathPatterns("/api/**");
        registry.addInterceptor(arrivingBodies).addPathPatterns("/api/**");
        registry.addInterceptor(uploadSize).addPathPatterns("/api/**").excludePathPatterns(UploadSizeCheck.OWN_FILES);
        registry.addInterceptor(importPlace).addPathPatterns("/api/**");
        registry.addInterceptor(uploadTurn).addPathPatterns("/api/**");
        registry.addInterceptor(bodyArrived).addPathPatterns("/api/**");
    }

    /**
     * The app's own pictures may be kept by browsers (see {@link #OWN_PICTURES}), checked by what they hold, never by
     * their date; every other file of the app is served as Spring Boot sets up. A folder is served from the folder of
     * its name: a file is looked for by the part of its path the pattern's stars stand for.
     */
    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        ContentEtags etags = new ContentEtags();
        kept(registry.addResourceHandler(OWN_PICTURES).addResourceLocations(APP_FILES), etags);
        for (String folder : OWN_PICTURE_FOLDERS) {
            kept(registry.addResourceHandler("/" + folder + "/**").addResourceLocations(APP_FILES + folder + "/"),
                    etags);
        }
    }

    /**
     * Kept by the browser that asked alone ({@code private}): an answer may carry that visitor's first CSRF cookie,
     * which a cache shared between visitors must not hand on.
     */
    private static void kept(ResourceHandlerRegistration files, ContentEtags etags) {
        files.setCacheControl(CacheControl.maxAge(OWN_PICTURES_FRESH).cachePrivate())
                .setUseLastModified(false)
                .setEtagGenerator(etags::of);
    }

    @Override
    public void addArgumentResolvers(List<HandlerMethodArgumentResolver> resolvers) {
        resolvers.add(new HttpLoginResolver());
        resolvers.add(generatorUsers);
    }

    /** Puts {@link RefusedRequestsUnlogged} in the place of Spring's own resolver, the last one asked. */
    @Override
    public void extendHandlerExceptionResolvers(List<HandlerExceptionResolver> resolvers) {
        resolvers.replaceAll(resolver -> resolver.getClass() == DefaultHandlerExceptionResolver.class
                ? new RefusedRequestsUnlogged() : resolver);
    }

    /**
     * Keeps no flash attributes, which are for a page redirected to after a form is posted: the app has none. Spring's
     * own manager looks for them in the HTTP session on every request, which reads the session from the database for
     * each of the app's files too (and writes it back).
     */
    @Bean
    static @NonNull BeanPostProcessor noFlashAttributes() {
        return new BeanPostProcessor() {
            @Override
            public Object postProcessAfterInitialization(Object bean, String name) {
                return bean instanceof FlashMapManager && name.equals(DispatcherServlet.FLASH_MAP_MANAGER_BEAN_NAME)
                        ? new NoFlashMaps() : bean;
            }
        };
    }

    /** A flash map manager that keeps none and finds none. */
    private static final class NoFlashMaps implements FlashMapManager {

        @Override
        public @Nullable FlashMap retrieveAndUpdate(HttpServletRequest request, HttpServletResponse response) {
            return null;
        }

        @Override
        public void saveOutputFlashMap(FlashMap flashMap, HttpServletRequest request, HttpServletResponse response) {
            // nothing is kept
        }
    }

    /** Puts {@link HttpLoginResolver} before Spring's own resolver of principals (see {@link ArgumentResolvers}). */
    @Bean
    static @NonNull BeanPostProcessor httpLoginResolverFirst() {
        return new BeanPostProcessor() {
            @Override
            public Object postProcessAfterInitialization(Object bean, String name) {
                if (bean instanceof RequestMappingHandlerAdapter adapter && adapter.getArgumentResolvers() != null) {
                    adapter.setArgumentResolvers(
                            ArgumentResolvers.first(adapter.getArgumentResolvers(), HttpLoginResolver.class));
                }
                return bean;
            }
        };
    }
}
