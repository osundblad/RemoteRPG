package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.store.Unwritten.Attempt;
import se.eris.rrpg.remoterpg.store.Unwritten.OfCampaign;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

/** What could not be written is read from its file as it was, and a file that is anything else is refused. */
class UnwrittenTests {

    private static final Instant AT = Instant.parse("2026-12-25T20:15:30.123456Z");
    private static final UUID CAMPAIGN = UUID.randomUUID();
    private static final UUID MAP = UUID.randomUUID();
    private static final UUID TOKEN = UUID.randomUUID();

    private static Change token() {
        Rows.TokenRow row = new Rows.TokenRow(TOKEN, TOKEN, CAMPAIGN, MAP, "PC", "\u00c5sa \"the\" Bold", 1.25, -0.1, 90,
                "#ffffff", null, null, 12, 0, null, true, false, AT, 0.5, -10);
        return new Change(Kinds.TOKEN, TOKEN, new Stored(row, List.of(
                List.of(new Rows.TokenStateRow(TOKEN, UUID.randomUUID(), null, 0, null)),
                List.of(new Rows.TokenWoundRow(TOKEN, 0, "Arm", 2, 5)), List.of())), true);
    }

    private static Unwritten unwritten() {
        Change fog = new Change(Kinds.FOG_STATE, MAP, Stored.of(new Rows.FogStateRow(MAP, new byte[]{1, -1},
                new byte[0], null, new byte[]{0}, AT)), false);
        Change gone = new Change(Kinds.WALL, UUID.randomUUID(), null, false);
        LaterWrite roll = LaterWrite.of(LogStatement.ROLL.sql(), UUID.randomUUID(), CAMPAIGN,
                OffsetDateTime.parse("2026-12-25T20:15:30.123456Z"), null, true, "{\"total\": 7}");
        LaterWrite line = LaterWrite.of(LogStatement.FIGHT_LINE.sql(), UUID.randomUUID(),
                OffsetDateTime.parse("2026-12-25T20:15Z"), 3, "\u202eHit", false);
        return new Unwritten("134", List.of(
                new OfCampaign(CAMPAIGN, UUID.randomUUID(), List.of(new Attempt(UUID.randomUUID(), 1)),
                        UUID.randomUUID(), List.of(token(), fog, gone), List.of(roll, line)),
                new OfCampaign(UUID.randomUUID(), null, List.of(), UUID.randomUUID(), List.of(gone), List.of())));
    }

    @Test
    void whatIsReadIsWhatWasSaved() {
        Unwritten saved = unwritten();

        String text = saved.toJson();

        assertThat(text).isASCII();
        assertThat(Unwritten.fromJson(text)).isEqualTo(saved);
        assertThat(saved.size()).isEqualTo(6);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "null", "7", "[{\"campaign\":\"x\",\"table\":\"token\"}]", "{\"format\":1}",
            "{\"format\":2}", "{\"format\":2,\"schema\":\"134\",\"campaigns\":[{}]}"})
    void anotherFileIsRefused(String text) {
        assertThatIllegalArgumentException().isThrownBy(() -> Unwritten.fromJson(text));
    }

    /** What a file holds is put into statements: only those the app sends itself, and whole rows of its tables. */
    @ParameterizedTest
    @CsvSource(quoteCharacter = '`', textBlock = """
            insert into fight_log_line, delete from app_user; insert into fight_log_line
            `"table":"token"`,         `"table":"app_user"`
            `"darkSight":0,`,          ``
            `"darkSight":0`,           `"darkSight":0,"more":1`
            `"darkSight":0`,           `"darkSight":null`
            `"time":"2026`,            `"day":"2026`
            """)
    void whatTheAppWouldNotWriteIsRefused_withoutSayingWhatItHolds(String written, String changed) {
        String text = unwritten().toJson();
        assertThat(text).contains(written);

        assertThatIllegalArgumentException().isThrownBy(() -> Unwritten.fromJson(text.replace(written, changed)))
                .withMessageStartingWith("It ").withMessageNotContaining("Bold").withNoCause();
    }

    @Test
    void aRowUnderTheIdOfAnotherIsRefused() {
        Change other = new Change(Kinds.TOKEN, UUID.randomUUID(), token().now(), true);
        String text = new Unwritten("134", List.of(new OfCampaign(CAMPAIGN, null, List.of(), UUID.randomUUID(),
                List.of(other), List.of()))).toJson();

        assertThatIllegalArgumentException().isThrownBy(() -> Unwritten.fromJson(text));
    }
}
