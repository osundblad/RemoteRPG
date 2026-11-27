package se.eris.rrpg.remoterpg.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import se.eris.rrpg.remoterpg.web.UploadTurnInterceptor;

/** Takes a campaign's turn for the uploads that change it (see {@link UploadTurnInterceptor}). */
@Configuration
class WebMvcConfig implements WebMvcConfigurer {

    private final UploadTurnInterceptor uploadTurn;

    WebMvcConfig(UploadTurnInterceptor uploadTurn) {
        this.uploadTurn = uploadTurn;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(uploadTurn).addPathPatterns("/api/**");
    }
}
