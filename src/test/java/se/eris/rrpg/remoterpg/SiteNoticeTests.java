package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.service.SiteNotice;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The notice at the top of the home page: put up and taken down (by admins: see SiteNoticeControllerTests), read by
 * everybody with the sign-in status, and kept in the database for the next start.
 */
@ApplicationTest
class SiteNoticeTests {

    @Autowired
    SiteNotice notice;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    PlatformTransactionManager transactions;
    @Autowired
    MockMvc mvc;
    @Autowired
    JsonMapper json;

    @AfterEach
    void takeItDown() {
        notice.set(null);
    }

    @Test
    void aNoticeIsTrimmedKept_andTakenDownWhenBlank() {
        assertThat(notice.set("  Down on Friday evening.\nBack on Saturday.  "))
                .isEqualTo("Down on Friday evening.\nBack on Saturday.");
        assertThat(jdbc.queryForObject("select text from site_notice", String.class))
                .isEqualTo("Down on Friday evening.\nBack on Saturday.");
        assertThat(new SiteNotice(jdbc, transactions).current()).as("read again, as after a restart")
                .isEqualTo("Down on Friday evening.\nBack on Saturday.");

        assertThat(notice.set("   ")).isNull();
        assertThat(notice.current()).isNull();
        assertThat(new SiteNotice(jdbc, transactions).current()).isNull();
    }

    @Test
    void aNoticeIsShort() {
        assertThat(notice.set("x".repeat(SiteNotice.MAX_LENGTH))).hasSize(SiteNotice.MAX_LENGTH);
        assertThatThrownBy(() -> notice.set("x".repeat(SiteNotice.MAX_LENGTH + 1)))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("at most " + SiteNotice.MAX_LENGTH);
    }

    @Test
    void everybodyReadsItWithTheSignInStatus() throws Exception {
        notice.set("New terms of use from Monday");

        MvcResult status = mvc.perform(MockMvcRequestBuilders.get("/api/auth/status")).andReturn();

        assertThat(json.readTree(status.getResponse().getContentAsString()).get("notice").asString())
                .isEqualTo("New terms of use from Monday");
    }
}
