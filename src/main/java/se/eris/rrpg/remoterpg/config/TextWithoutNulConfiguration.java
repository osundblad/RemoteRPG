package se.eris.rrpg.remoterpg.config;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.bind.WebDataBinder;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.bind.annotation.InitBinder;
import se.eris.rrpg.remoterpg.store.TextWithoutNul;
import tools.jackson.core.JsonParser;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.JacksonModule;
import tools.jackson.databind.KeyDeserializer;
import tools.jackson.databind.deser.jdk.StringDeserializer;
import tools.jackson.databind.module.SimpleModule;

import java.beans.PropertyEditorSupport;

/**
 * Text coming in may not hold the character NUL (U+0000), which the database cannot store (see
 * {@link TextWithoutNul}): JSON read by the app's mapper (request bodies, STOMP commands, campaign and map imports)
 * and request parameters, path variables and headers are refused with it, as a request it cannot read.
 */
@Configuration(proxyBeanMethods = false)
public class TextWithoutNulConfiguration {

    /** The JSON text and keys of the app's mapper, refused with a NUL. */
    @Bean
    @NonNull JacksonModule textWithoutNul() {
        return new SimpleModule("text-without-nul")
                .addDeserializer(String.class, new Text())
                .addKeyDeserializer(String.class, new Key());
    }

    /** A JSON text, read as Jackson reads one, then refused if it holds a NUL. */
    static final class Text extends StringDeserializer {
        @Override
        public String deserialize(JsonParser parser, DeserializationContext context) {
            String text = super.deserialize(parser, context);
            if (text != null && text.indexOf('\0') >= 0) {
                return (String) context.handleWeirdStringValue(String.class, text, TextWithoutNul.REFUSED);
            }
            return text;
        }
    }

    /** A JSON object's key, refused if it holds a NUL. */
    static final class Key extends KeyDeserializer {
        @Override
        public Object deserializeKey(String key, DeserializationContext context) {
            if (key.indexOf('\0') >= 0) {
                return context.handleWeirdKey(String.class, key, TextWithoutNul.REFUSED);
            }
            return key;
        }
    }

    /** Request parameters, path variables and headers bound as text, refused with a NUL. */
    @ControllerAdvice
    static class Parameters {
        @InitBinder
        void textWithoutNul(WebDataBinder binder) {
            binder.registerCustomEditor(String.class, new PropertyEditorSupport() {
                @Override
                public void setAsText(@Nullable String text) {
                    if (text != null && text.indexOf('\0') >= 0) {
                        throw new IllegalArgumentException(TextWithoutNul.REFUSED);
                    }
                    setValue(text);
                }
            });
        }
    }
}
