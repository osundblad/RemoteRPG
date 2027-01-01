package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.store.DelayedWrites.Key;
import se.eris.rrpg.remoterpg.store.Unwritten.Attempt;
import se.eris.rrpg.remoterpg.store.Unwritten.OfCampaign;

import java.time.Instant;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Stream;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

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
                new OfCampaign(CAMPAIGN, UUID.randomUUID(), List.of(new Attempt(UUID.randomUUID(), 1, Set.of()),
                        new Attempt(UUID.randomUUID(), 0, Set.of(new Key(Kinds.TOKEN, TOKEN)))),
                        UUID.randomUUID(), List.of(token(), fog, gone), List.of(roll, line)),
                new OfCampaign(UUID.randomUUID(), null, List.of(), UUID.randomUUID(), List.of(gone), List.of())));
    }

    private static OfCampaign withLogs(LaterWrite... statements) {
        return new OfCampaign(UUID.randomUUID(), UUID.randomUUID(), List.of(), UUID.randomUUID(), List.of(token()),
                List.of(statements));
    }

    /** All or none of a campaign's logs, as the saves that may have been made count their statements. */
    @Test
    void theLogsThatHaveRoomAreKept_andThePlayStateAlways() {
        OfCampaign small = withLogs(LaterWrite.of("x", "a"));
        OfCampaign large = withLogs(LaterWrite.of("x", "b"), LaterWrite.of("x", "c".repeat(10_000)));
        Unwritten all = new Unwritten("134", List.of(large, small));

        assertThat(all.withLogsWithin(5_000).campaigns()).containsExactly(large.withoutLogs(), small);
        assertThat(all.withLogsWithin(large.logsInFile()).campaigns()).containsExactly(large.withoutLogs(), small);
        assertThat(all.withLogsWithin(1_000_000)).isEqualTo(all);
        assertThat(all.withLogsWithin(0)).isEqualTo(all.withoutLogs());
        assertThat(all.withLogsWithin(large.logsInFile() + small.logsInFile())).isEqualTo(all);
        assertThat(all.withoutLogs().hasLogs()).isFalse();
        assertThat(large.withoutLogs().changes()).isEqualTo(large.changes());
    }

    /** One without the id of a save is there for what it holds only. */
    @Test
    void withoutItsLogsACampaignWithNothingElseIsLeftOut_unlessItSaysWhichSaveItGoesOnFrom() {
        List<LaterWrite> logs = List.of(LaterWrite.of("x", "a"));
        OfCampaign goesOn = new OfCampaign(CAMPAIGN, UUID.randomUUID(), List.of(), UUID.randomUUID(), List.of(), logs);
        OfCampaign refused = new OfCampaign(CAMPAIGN, null, List.of(), UUID.randomUUID(), List.of(), logs);

        assertThat(new Unwritten("134", List.of(goesOn, refused)).withoutLogs().campaigns())
                .containsExactly(goesOn.withoutLogs());
        assertThat(new Unwritten("134", List.of(goesOn, refused)).withLogsWithin(0).campaigns())
                .containsExactly(goesOn.withoutLogs());
    }

    @Test
    void aCampaignThatIsThereTwiceIsCountedOnceAmongThoseWithoutTheirLogs() {
        List<LaterWrite> logs = List.of(LaterWrite.of("x", "a"));
        OfCampaign before = new OfCampaign(CAMPAIGN, UUID.randomUUID(), List.of(), UUID.randomUUID(), List.of(), logs);
        OfCampaign after = new OfCampaign(CAMPAIGN, UUID.randomUUID(), List.of(), UUID.randomUUID(), List.of(), logs);
        Unwritten all = new Unwritten("134", List.of(before, after, withLogs(LaterWrite.of("x", "b"))));

        assertThat(all.campaignsWithLogsNotIn(all.withoutLogs())).isEqualTo(2);
        assertThat(all.campaignsWithLogsNotIn(all)).isZero();
    }

    /** So that what waits may be more than there is memory for twice. */
    @Test
    void itIsWrittenAPieceAtATime() {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        List<Integer> writtenBefore = new ArrayList<>();
        Object looks = new Object() {
            @SuppressWarnings("unused")
            public String getText() {
                writtenBefore.add(out.size());
                return "x".repeat(50_000);
            }
        };
        LaterWrite statement = LaterWrite.of("x", looks);

        new Unwritten("134", List.of(withLogs(statement, statement), withLogs(statement))).writeTo(out);

        assertThat(writtenBefore).hasSize(3);
        assertThat(writtenBefore.get(1)).isGreaterThan(30_000);
        assertThat(writtenBefore.get(2)).isGreaterThan(80_000);
    }

    /** As JSON all of them would take many times the memory that they do once read. */
    @Test
    void itIsReadACampaignAtATime() throws IOException {
        List<OfCampaign> many = Stream.generate(() -> new OfCampaign(UUID.randomUUID(), UUID.randomUUID(), List.of(),
                UUID.randomUUID(), List.of(), List.of())).limit(200).toList();
        byte[] text = UnwrittenText.toJson(new Unwritten("134", many)).getBytes(StandardCharsets.UTF_8);
        String bad = new String(text, StandardCharsets.UTF_8).replaceFirst("\"maybe\"", "\"other\"");
        InputStream in = new ByteArrayInputStream(bad.getBytes(StandardCharsets.UTF_8));

        assertThatIllegalArgumentException().isThrownBy(() -> Unwritten.readFrom(in));

        assertThat(in.available()).as("the rest, after the first that is wrong").isGreaterThan(text.length / 2);
        assertThat(Unwritten.readFrom(new ByteArrayInputStream(text)).campaigns()).isEqualTo(many);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "{}", "[]", "{\"format\":2}", "{\"format\":2,\"schema\":\"1\"}",
            "{\"format\":2,\"schema\":7,\"campaigns\":[]}", "{\"format\":2,\"schema\":\"1\",\"campaigns\":{}}",
            "{\"format\":2,\"schema\":\"1\",\"campaigns\":[]", "{\"format\":2,\"schema\":\"1\",\"campaigns\":[",
            "{\"format\":2,\"schema\":\"1\",\"campaigns\":[]}[]",
            "{\"format\":2,\"schema\":\"1\",\"campaigns\":[],\"more\":1}"})
    void aFileThatIsNotWholeOrHasMoreIsRefused(String text) {
        assertThatIllegalArgumentException().isThrownBy(() -> UnwrittenText.fromJson(text));
        assertThat(UnwrittenText.fromJson("{\"format\":2,\"schema\":null,\"campaigns\":[]}"))
                .isEqualTo(new Unwritten(null, List.of()));
    }

    /** A disk that fails is not a file of another version. */
    @Test
    void aFileThatCannotBeReadSaysSo() {
        InputStream fails = new InputStream() {
            @Override
            public int read() throws IOException {
                throw new IOException("Input/output error");
            }
        };

        assertThatThrownBy(() -> Unwritten.readFrom(fails)).isInstanceOf(IOException.class)
                .hasMessage("Input/output error");
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "plain", "\u00e5", "\u4e00", "\ud83d\ude00", "\"", "\\", "\u0001", "\u007f"})
    void theLogsTakeNoMoreInTheFileThanTheyCountAs(String text) {
        OfCampaign of = withLogs(LaterWrite.of(LogStatement.ROLL.sql(), UUID.randomUUID(), CAMPAIGN,
                OffsetDateTime.parse("2026-12-25T20:15:30.123456+01:00"), null, true, text.repeat(1_000)));

        int taken = UnwrittenText.toJson(new Unwritten("134", List.of(of))).length()
                - UnwrittenText.toJson(new Unwritten("134", List.of(of.withoutLogs()))).length();

        assertThat((long) taken).isLessThanOrEqualTo(of.logsInFile());
    }

    @Test
    void whatIsReadIsWhatWasSaved() {
        Unwritten saved = unwritten();

        String text = UnwrittenText.toJson(saved);

        assertThat(text).isASCII();
        assertThat(UnwrittenText.fromJson(text)).isEqualTo(saved);
        assertThat(saved.size()).isEqualTo(6);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "null", "7", "[{\"campaign\":\"x\",\"table\":\"token\"}]", "{\"format\":1}",
            "{\"format\":2}", "{\"format\":2,\"schema\":\"134\",\"campaigns\":[{}]}"})
    void anotherFileIsRefused(String text) {
        assertThatIllegalArgumentException().isThrownBy(() -> UnwrittenText.fromJson(text));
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
        String text = UnwrittenText.toJson(unwritten());
        assertThat(text).contains(written);

        assertThatIllegalArgumentException().isThrownBy(() -> UnwrittenText.fromJson(text.replace(written, changed)))
                .withMessageStartingWith("It ").withMessageNotContaining("Bold").withNoCause();
    }

    @Test
    void aRowUnderTheIdOfAnotherIsRefused() {
        Change other = new Change(Kinds.TOKEN, UUID.randomUUID(), token().now(), true);
        String text = UnwrittenText.toJson(new Unwritten("134", List.of(new OfCampaign(CAMPAIGN, null, List.of(),
                UUID.randomUUID(), List.of(other), List.of()))));

        assertThatIllegalArgumentException().isThrownBy(() -> UnwrittenText.fromJson(text));
    }

    private static String fileOf(UUID campaign, List<Change> changes, List<LaterWrite> statements) {
        return UnwrittenText.toJson(new Unwritten("134", List.of(new OfCampaign(campaign, UUID.randomUUID(), List.of(),
                UUID.randomUUID(), changes, statements))));
    }

    @Test
    void whatIsOfAnotherCampaignIsRefused() {
        UUID other = UUID.randomUUID();
        Stored settings = Kinds.GAME_SESSION.toStored().apply(new GameSession("Theirs", "JOIN1"));
        Change theirs = new Change(Kinds.GAME_SESSION, Kinds.GAME_SESSION.id(settings), settings, false);
        Change gone = new Change(Kinds.GAME_SESSION, CAMPAIGN, null, false);
        Stored token = token().now();
        Change withAChildOfAnother = new Change(Kinds.TOKEN, TOKEN, new Stored(token.row(), List.of(List.of(),
                List.of(new Rows.TokenWoundRow(other, 0, "Arm", 2, 5)), List.of())), true);

        assertThat(UnwrittenText.fromJson(fileOf(CAMPAIGN, List.of(token()), List.of())).size()).isEqualTo(1);
        for (String text : List.of(fileOf(other, List.of(token()), List.of()),
                fileOf(CAMPAIGN, List.of(theirs), List.of()), fileOf(CAMPAIGN, List.of(gone), List.of()),
                fileOf(CAMPAIGN, List.of(withAChildOfAnother), List.of()))) {
            assertThatIllegalArgumentException().isThrownBy(() -> UnwrittenText.fromJson(text));
        }
    }

    /** Each with the campaign's id where its SQL has the campaign. */
    @ParameterizedTest
    @EnumSource(LogStatement.class)
    void aStatementOfAnotherCampaignIsRefused(LogStatement statement) {
        String sql = statement.sql();
        int marks = (int) sql.chars().filter(c -> c == '?').count();
        Matcher columns = Pattern.compile("insert into \\w+ \\(([^)]*)\\).*").matcher(sql);
        int at = columns.matches() ? List.of(columns.group(1).split(", ")).indexOf("session_id")
                : (int) sql.substring(0, sql.indexOf("session_id = ?")).chars().filter(c -> c == '?').count();
        Object[] values = new Object[marks];
        if (at >= 0) {
            values[at] = CAMPAIGN;
        }
        List<LaterWrite> written = List.of(LaterWrite.of(sql, values));

        assertThat(UnwrittenText.fromJson(fileOf(CAMPAIGN, List.of(), written)).size()).isEqualTo(1);
        String others = fileOf(UUID.randomUUID(), List.of(), written);
        if (at >= 0) {
            assertThatIllegalArgumentException().isThrownBy(() -> UnwrittenText.fromJson(others));
        } else {
            assertThat(statement).as("only names its fight").isEqualTo(LogStatement.FIGHT_LINE);
        }
    }
}
