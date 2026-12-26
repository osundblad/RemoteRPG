package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** How a user is shown where an email is wanted. */
class AppUserLabelTests {

    @Test
    void aUserIsShownByTheirEmail_orByTheirDisplayNameWithoutOne() {
        assertThat(new AppUser("ann@example.com", "Ann Andersson", "Ann").label()).isEqualTo("ann@example.com");
        assertThat(new AppUser(null, "Ann Andersson", "Ann").label()).isEqualTo("Ann (no email)");
    }
}
