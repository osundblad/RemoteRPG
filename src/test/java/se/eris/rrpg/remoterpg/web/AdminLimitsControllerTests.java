package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.util.unit.DataSize;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.LimitSettings;
import se.eris.rrpg.remoterpg.service.Limits;
import se.eris.rrpg.remoterpg.web.AdminLimitsController.LimitsChange;
import tools.jackson.databind.json.JsonMapper;

import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** The admins see the limits, only superadmins change them, and the log says who did. */
@ExtendWith(OutputCaptureExtension.class)
class AdminLimitsControllerTests {

    private static final LimitsChange CHANGE = read("""
            {"values": {"tokensPerMap": 100}, "was": {"tokensPerMap": 500}}""");

    private static LimitsChange read(String body) {
        return JsonMapper.builder().build().readValue(body, LimitsChange.class);
    }

    private final LimitSettings settings = mock(LimitSettings.class);
    private final UserAccess users = mock(UserAccess.class);
    private final MockHttpServletRequest request = new MockHttpServletRequest();
    private final AdminLimitsController controller = new AdminLimitsController(
            new Limits(DataSize.ofMegabytes(20), DataSize.ofMegabytes(100)), settings,
            new Authorization(new RrpgAuthProperties(true, List.of())), users);

    private static TestingAuthenticationToken signedIn(String... roles) {
        return new TestingAuthenticationToken("someone", null, roles);
    }

    @BeforeEach
    void changeOne() {
        when(settings.change(Map.of("tokensPerMap", 100L), Map.of("tokensPerMap", 500L)))
                .thenReturn(List.of(new LimitSettings.Change("tokensPerMap", 500, 100)));
    }

    @Test
    void anAdminSeesTheFourValuesOfEach() {
        assertThat(controller.limits(signedIn("ROLE_ADMIN")))
                .contains(new Limits.Values("tokensPerMap", 500, 500, 20, 500));
    }

    @Test
    void nobodyElseSeesThem() {
        refused(() -> controller.limits(signedIn("ROLE_GM")), HttpStatus.FORBIDDEN, "");
    }

    @Test
    void aSuperadminChangesThem_andTheLogSaysWho(CapturedOutput output) {
        UUID by = UUID.randomUUID();
        when(users.currentUserId(request)).thenReturn(Optional.of(by));

        controller.change(CHANGE, superadmin(), request);

        assertThat(output).contains("Limit tokensPerMap changed from 500 to 100 by user " + by);
    }

    @ParameterizedTest
    @ValueSource(strings = {"100.9", "100.0", "\"100\"", "\"\"", "\" \"", "true", "[100]", "{}",
            "99999999999999999999999"})
    void onlyWholeNumbersAreTaken(String value) {
        for (String body : List.of("{\"values\": {\"tokensPerMap\": " + value + "}}",
                "{\"values\": {\"tokensPerMap\": 100}, \"was\": {\"tokensPerMap\": " + value + "}}")) {
            refused(() -> controller.change(read(body), superadmin(), request), HttpStatus.BAD_REQUEST,
                    "A limit is a whole number");
        }
        verify(settings, never()).change(any(), any());
    }

    @Test
    void nullSetsOneBackToItsDefault_andWasMayBeLeftOut() {
        controller.change(read("{\"values\": {\"tokensPerMap\": null}}"), superadmin(), request);

        verify(settings).change(Collections.singletonMap("tokensPerMap", null), null);
    }

    private static TestingAuthenticationToken superadmin() {
        return signedIn("ROLE_ADMIN", "ROLE_" + RrpgAuthProperties.SUPERADMIN_ROLE);
    }

    @Test
    void anAdminOrAnybodyElseChangesNone() {
        for (TestingAuthenticationToken who : List.of(signedIn("ROLE_ADMIN"), signedIn("ROLE_GM"), signedIn())) {
            refused(() -> controller.change(CHANGE, who, request), HttpStatus.FORBIDDEN, "Only a superadmin");
        }
        verify(settings, never()).change(any(), any());
    }
}
