package se.eris.rrpg.remoterpg.config;

import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerAdapter;
import se.eris.rrpg.remoterpg.web.CampaignPathCheck;
import se.eris.rrpg.remoterpg.web.GeneratorUserResolver;
import se.eris.rrpg.remoterpg.web.HttpLoginResolver;
import se.eris.rrpg.remoterpg.web.UploadTurnInterceptor;

import java.util.List;

/**
 * Refuses a campaign's id in a path not written as one is ({@link CampaignPathCheck}), first; then takes a campaign's
 * turn for the uploads that change it (see {@link UploadTurnInterceptor}). Gives the controllers the caller's campaign
 * login ({@link HttpLoginResolver}) and who works with table projects ({@link GeneratorUserResolver}) as parameters.
 */
@Configuration
class WebMvcConfig implements WebMvcConfigurer {

    private final CampaignPathCheck campaignPath;
    private final UploadTurnInterceptor uploadTurn;
    private final GeneratorUserResolver generatorUsers;

    WebMvcConfig(CampaignPathCheck campaignPath, UploadTurnInterceptor uploadTurn,
                 GeneratorUserResolver generatorUsers) {
        this.campaignPath = campaignPath;
        this.uploadTurn = uploadTurn;
        this.generatorUsers = generatorUsers;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(campaignPath).addPathPatterns("/api/**");
        registry.addInterceptor(uploadTurn).addPathPatterns("/api/**");
    }

    @Override
    public void addArgumentResolvers(List<HandlerMethodArgumentResolver> resolvers) {
        resolvers.add(new HttpLoginResolver());
        resolvers.add(generatorUsers);
    }

    /** Puts {@link HttpLoginResolver} before Spring's own resolver of principals (see {@link ArgumentResolvers}). */
    @Bean
    static BeanPostProcessor httpLoginResolverFirst() {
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
