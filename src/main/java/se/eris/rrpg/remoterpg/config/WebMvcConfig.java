package se.eris.rrpg.remoterpg.config;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.servlet.DispatcherServlet;
import org.springframework.web.servlet.FlashMap;
import org.springframework.web.servlet.FlashMapManager;
import org.springframework.web.servlet.HandlerExceptionResolver;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerAdapter;
import org.springframework.web.servlet.mvc.support.DefaultHandlerExceptionResolver;
import se.eris.rrpg.remoterpg.web.BodyArrivedCheck;
import se.eris.rrpg.remoterpg.web.CampaignPathCheck;
import se.eris.rrpg.remoterpg.web.GeneratorUserResolver;
import se.eris.rrpg.remoterpg.web.HttpLoginResolver;
import se.eris.rrpg.remoterpg.web.UploadTurnInterceptor;

import java.util.List;

/**
 * Refuses a campaign's id in a path not written as one is ({@link CampaignPathCheck}), first; then takes a campaign's
 * turn for the uploads that change it (see {@link UploadTurnInterceptor}); then checks a request whose body has
 * arrived, that it still counts as it was let in ({@link BodyArrivedCheck}). Gives the controllers the caller's campaign
 * login ({@link HttpLoginResolver}) and who works with table projects ({@link GeneratorUserResolver}) as parameters. Leaves
 * refused requests out of the log ({@link RefusedRequestsUnlogged}).
 */
@Configuration
class WebMvcConfig implements WebMvcConfigurer {

    private final CampaignPathCheck campaignPath;
    private final UploadTurnInterceptor uploadTurn;
    private final BodyArrivedCheck bodyArrived;
    private final GeneratorUserResolver generatorUsers;

    WebMvcConfig(CampaignPathCheck campaignPath, UploadTurnInterceptor uploadTurn, BodyArrivedCheck bodyArrived,
                 GeneratorUserResolver generatorUsers) {
        this.campaignPath = campaignPath;
        this.uploadTurn = uploadTurn;
        this.bodyArrived = bodyArrived;
        this.generatorUsers = generatorUsers;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(campaignPath).addPathPatterns("/api/**");
        registry.addInterceptor(uploadTurn).addPathPatterns("/api/**");
        registry.addInterceptor(bodyArrived).addPathPatterns("/api/**");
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
