package se.eris.rrpg.remoterpg.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import se.eris.rrpg.remoterpg.web.CampaignPathCheck;
import se.eris.rrpg.remoterpg.web.UploadTurnInterceptor;

/**
 * Refuses a campaign's id in a path not written as one is ({@link CampaignPathCheck}), first; then takes a campaign's
 * turn for the uploads that change it (see {@link UploadTurnInterceptor}).
 */
@Configuration
class WebMvcConfig implements WebMvcConfigurer {

    private final CampaignPathCheck campaignPath;
    private final UploadTurnInterceptor uploadTurn;

    WebMvcConfig(CampaignPathCheck campaignPath, UploadTurnInterceptor uploadTurn) {
        this.campaignPath = campaignPath;
        this.uploadTurn = uploadTurn;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(campaignPath).addPathPatterns("/api/**");
        registry.addInterceptor(uploadTurn).addPathPatterns("/api/**");
    }
}
