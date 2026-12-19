package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A form's content type, as the campaign's order and the check that a body arrived take it: the media type as a whole,
 * its parameters aside, as Tomcat takes it when it reads a form's fields.
 */
class FormContentTypeTests {

    @ParameterizedTest
    @ValueSource(strings = {"application/x-www-form-urlencoded", "application/x-www-form-urlencoded;charset=UTF-8",
            "Application/X-WWW-Form-Urlencoded ; charset=UTF-8", " application/x-www-form-urlencoded "})
    void aFormsMediaTypeIsAForm(String type) {
        assertThat(CampaignOrderFilter.isForm(type)).isTrue();
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"application/x-www-form-urlencodedx", "application/x-www-form-urlencoded-extra",
            "application/json", "multipart/form-data; boundary=x", ""})
    void anyOtherIsNot(String type) {
        assertThat(CampaignOrderFilter.isForm(type)).isFalse();
    }
}
