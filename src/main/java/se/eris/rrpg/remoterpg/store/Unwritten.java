package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.store.DelayedWrites.Key;
import tools.jackson.core.JsonGenerator;
import tools.jackson.core.JsonParser;
import tools.jackson.core.JsonToken;
import tools.jackson.core.exc.JacksonIOException;
import tools.jackson.core.json.JsonWriteFeature;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * What could not be written when the server stopped, as it is kept in a file (see {@link UnwrittenFiles}) and put back
 * at the next start (see {@link UnwrittenRestore}).
 *
 * @param schema    the version of the database's tables the rows are of
 * @param campaigns the campaigns with something that was not written
 */
record Unwritten(@Nullable String schema, List<OfCampaign> campaigns) {

    /** The files before these were a list of changes that did not say which save they go on from. */
    private static final int FORMAT = 2;
    /**
     * The file is looked at in a terminal too: in ASCII, a name or a text cannot hold a character the terminal acts on,
     * or one that turns the direction of what follows. What is read must have every column, and no other.
     */
    private static final JsonMapper JSON = JsonMapper.builder().enable(JsonWriteFeature.ESCAPE_NON_ASCII)
            .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
            .enable(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
            .enable(DeserializationFeature.FAIL_ON_MISSING_CREATOR_PROPERTIES).build();

    /**
     * What was not written of a campaign. One is there twice when a save of it was under way as the file was made: once
     * going on from the save before it, and once from that save itself. The database can only have one of them.
     *
     * @param saved      the id of the last save the database has for sure; null when it is not known, or when these are
     *                   what the database refused, so that they are never put back by themselves
     * @param maybe      the saves tried since, of which nobody knows whether the database has them
     * @param next       the id of the save that puts all of this back
     * @param changes    what the things that changed are now
     * @param statements the statements of its logs, in their order
     */
    record OfCampaign(UUID campaign, @Nullable UUID saved, List<Attempt> maybe, UUID next, List<Change> changes,
                      List<LaterWrite> statements) {

        OfCampaign {
            maybe = List.copyOf(maybe);
            changes = List.copyOf(changes);
            statements = List.copyOf(statements);
        }

        int size() {
            return changes.size() + statements.size();
        }

        /** The play state alone. */
        OfCampaign withoutLogs() {
            return new OfCampaign(campaign, saved, maybe, next, changes, List.of());
        }

        boolean hasLogs() {
            return !statements.isEmpty();
        }

        /** About how many characters the statements take in the file. */
        long logsInFile() {
            return statements.stream().mapToLong(Unwritten::inFile).sum();
        }

        /** Whether there is a save it may be put back on; not so for what the database refused. */
        boolean goesOnFromASave() {
            return saved != null || !maybe.isEmpty();
        }

        /**
         * The id of the save that puts all of this back but for changes the database refuses: should these not get into
         * a file of their own, the next start can tell that this one still has something.
         */
        UUID nextButTheRefused() {
            return UUID.nameUUIDFromBytes((next + " but the refused").getBytes(StandardCharsets.UTF_8));
        }
    }

    /**
     * A save.
     *
     * @param save       its id
     * @param statements how many of the first statements that waited it sent
     * @param newer      those of the {@code changes} of which it wrote something newer: if the database has it, they
     *                   are not put back. Only in files from before a campaign could be there twice.
     */
    record Attempt(UUID save, int statements, Set<Key> newer) {

        Attempt {
            newer = Collections.unmodifiableSet(new LinkedHashSet<>(newer));
        }
    }

    Unwritten {
        campaigns = List.copyOf(campaigns);
    }

    /** How many changes and statements there are. */
    int size() {
        return campaigns.stream().mapToInt(OfCampaign::size).sum();
    }

    /** The play state alone, without the logs. */
    Unwritten withoutLogs() {
        return new Unwritten(schema, campaigns.stream().map(OfCampaign::withoutLogs)
                .filter(of -> of.size() > 0 || of.goesOnFromASave()).toList());
    }

    /**
     * With the logs of as many campaigns as have room in so many characters of the file, and the play state of all. The
     * smallest logs come first, so that a campaign with many does not take the room of those with a few.
     */
    Unwritten withLogsWithin(long most) {
        Set<UUID> within = new HashSet<>();
        long room = most;
        // Each is counted once: all of them may be hundreds of millions of characters
        List<Map.Entry<UUID, Long>> sizes = campaigns.stream().map(of -> Map.entry(of.next(), of.logsInFile()))
                .sorted(Map.Entry.comparingByValue()).toList();
        for (Map.Entry<UUID, Long> size : sizes) {
            room -= size.getValue();
            if (room < 0) {
                break;
            }
            within.add(size.getKey());
        }
        return new Unwritten(schema, campaigns.stream().map(of -> within.contains(of.next()) ? of : of.withoutLogs())
                .filter(of -> of.size() > 0 || of.goesOnFromASave()).toList());
    }

    /** How many campaigns have logs here that the {@code other} does not have. */
    long campaignsWithLogsNotIn(Unwritten other) {
        Set<UUID> there = other.campaigns.stream().filter(OfCampaign::hasLogs).map(OfCampaign::next)
                .collect(Collectors.toSet());
        return campaigns.stream().filter(of -> of.hasLogs() && !there.contains(of.next())).map(OfCampaign::campaign)
                .distinct().count();
    }

    boolean hasLogs() {
        return campaigns.stream().anyMatch(OfCampaign::hasLogs);
    }

    /** The statement with its values; a value that is no text, and the names around them all, are short. */
    private static long inFile(LaterWrite statement) {
        long characters = 50 + statement.sql().length();
        for (Object arg : statement.args()) {
            characters += arg instanceof String text ? inFile(text) : 60;
        }
        return characters;
    }

    /** A character that is not plain ASCII, or that JSON escapes, takes up to six. */
    private static long inFile(String text) {
        return 3 + text.chars().mapToLong(c -> c < ' ' || c > '~' || c == '"' || c == '\\' ? 6 : 1).sum();
    }

    /** Writes it as JSON, a change and a statement at a time: all at once may be more than there is memory for. */
    void writeTo(OutputStream out) {
        try (JsonGenerator json = JSON.createGenerator(out)) {
            json.writeStartObject();
            json.writeName("format").writeNumber(FORMAT);
            json.writeName("schema").writePOJO(schema);
            json.writeName("campaigns").writeStartArray();
            campaigns.forEach(of -> write(json, of));
            json.writeEndArray();
            json.writeEndObject();
        }
    }

    private static void write(JsonGenerator json, OfCampaign of) {
        json.writeStartObject();
        json.writeName("campaign").writePOJO(of.campaign());
        json.writeName("saved").writePOJO(of.saved());
        write(json, "maybe", of.maybe(), Unwritten::json);
        json.writeName("next").writePOJO(of.next());
        write(json, "changes", of.changes(), Unwritten::json);
        write(json, "statements", of.statements(), Unwritten::json);
        json.writeEndObject();
    }

    private static <T> void write(JsonGenerator json, String name, List<T> all, Function<T, Map<String, Object>> one) {
        json.writeName(name).writeStartArray();
        all.forEach(each -> json.writePOJO(one.apply(each)));
        json.writeEndArray();
    }

    private static Map<String, Object> json(Attempt attempt) {
        Map<String, Object> json = new LinkedHashMap<>();
        json.put("save", attempt.save());
        json.put("statements", attempt.statements());
        if (!attempt.newer().isEmpty()) {
            json.put("newer", attempt.newer().stream()
                    .map(key -> Map.of("table", key.kind().table().name(), "id", key.id())).toList());
        }
        return json;
    }

    private static Map<String, Object> json(Change change) {
        Map<String, Object> json = new LinkedHashMap<>();
        json.put("table", change.kind().table().name());
        json.put("id", change.id());
        json.put("row", change.now() == null ? null : change.now().row());
        json.put("children", change.now() == null ? null : change.now().children());
        json.put("childrenChanged", change.childrenChanged());
        return json;
    }

    private static Map<String, Object> json(LaterWrite statement) {
        Map<String, Object> json = new LinkedHashMap<>();
        json.put("statement", statement.sql());
        json.put("values", statement.args().stream().map(Unwritten::value).toList());
        return json;
    }

    /** A value with its type, when JSON has none for it. */
    private static @Nullable Object value(@Nullable Object value) {
        return switch (value) {
            case UUID id -> Map.of("uuid", id.toString());
            case OffsetDateTime time -> Map.of("time", time.toString());
            case null, default -> value;
        };
    }

    /**
     * What a file holds, read a campaign at a time: as JSON each takes many times the memory that it does once read.
     *
     * @throws IllegalArgumentException when it is not all as this version of the app writes it
     * @throws IOException              when the file itself cannot be read
     */
    static @NonNull Unwritten readFrom(InputStream in) throws IOException {
        try (JsonParser json = JSON.createParser(in)) {
            // The format comes first, as the rest is only known to be readable by it
            if (json.nextToken() != JsonToken.START_OBJECT || !"format".equals(json.nextName())
                    || json.nextIntValue(0) != FORMAT) {
                throw new IllegalArgumentException("It is from another version of the app");
            }
            require("schema".equals(json.nextName()));
            require(json.nextToken() == JsonToken.VALUE_STRING || json.currentToken() == JsonToken.VALUE_NULL);
            String schema = json.getValueAsString(null);
            require("campaigns".equals(json.nextName()) && json.nextToken() == JsonToken.START_ARRAY);
            List<OfCampaign> campaigns = new ArrayList<>();
            while (json.nextToken() != JsonToken.END_ARRAY) {
                JsonNode of = json.readValueAsTree();
                campaigns.add(campaign(of));
            }
            require(json.nextToken() == JsonToken.END_OBJECT && json.nextToken() == null);
            return new Unwritten(schema, campaigns);
        } catch (IllegalArgumentException e) {
            throw e;
        } catch (JacksonIOException e) {
            throw e.getCause();
        } catch (RuntimeException e) {
            // Without what it says, which may quote the players' texts
            throw new IllegalArgumentException("It cannot be read (" + e.getClass().getSimpleName() + ")");
        }
    }

    private static void require(boolean asWritten) {
        if (!asWritten) {
            throw new IllegalArgumentException("It is not as the app writes it");
        }
    }

    private static OfCampaign campaign(JsonNode json) {
        UUID campaign = uuid(json.required("campaign"));
        List<Attempt> maybe = new ArrayList<>();
        json.required("maybe").forEach(attempt -> maybe.add(attempt(attempt)));
        List<Change> changes = new ArrayList<>();
        json.required("changes").forEach(change -> changes.add(change(campaign, change)));
        List<LaterWrite> statements = new ArrayList<>();
        json.required("statements").forEach(statement -> statements.add(statement(campaign, statement)));
        JsonNode saved = json.required("saved");
        return new OfCampaign(campaign, saved.isNull() ? null : uuid(saved), maybe,
                uuid(json.required("next")), changes, statements);
    }

    private static Attempt attempt(JsonNode json) {
        Set<Key> newer = new LinkedHashSet<>();
        // Only in some files of the versions before
        json.path("newer").forEach(key -> newer.add(new Key(kind(key), uuid(key.required("id")))));
        return new Attempt(uuid(json.required("save")), json.required("statements").intValue(), newer);
    }

    private static Kind<?> kind(JsonNode json) {
        String table = json.required("table").asString();
        return Kinds.ALL.stream().filter(k -> k.table().name().equals(table)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("It has a row of an unknown table"));
    }

    /**
     * A change of the campaign's own only, as far as its rows say: the fog's names its map, which the file may not
     * have. The campaign itself is never deleted later, so none says that it was.
     */
    private static Change change(UUID campaign, JsonNode json) {
        Kind<?> kind = kind(json);
        UUID id = uuid(json.required("id"));
        JsonNode row = json.required("row");
        if (row.isNull()) {
            if (kind == Kinds.GAME_SESSION) {
                throw new IllegalArgumentException("It deletes a campaign");
            }
            return new Change(kind, id, null, false);
        }
        JsonNode lists = json.required("children");
        if (lists.size() != kind.children().size()) {
            throw new IllegalArgumentException("It has a row without its child rows");
        }
        List<List<? extends Record>> children = new ArrayList<>();
        for (int i = 0; i < lists.size(); i++) {
            List<Record> rows = new ArrayList<>();
            for (JsonNode child : lists.get(i)) {
                rows.add(childRow(kind.children().get(i), id, child));
            }
            children.add(rows);
        }
        Stored now = new Stored(JSON.treeToValue(row, kind.table().type()), children);
        if (!id.equals(kind.id(now))) {
            throw new IllegalArgumentException("It has a row with the id of another");
        }
        UUID of = kind.campaign(now);
        if (of != null && !of.equals(campaign)) {
            throw new IllegalArgumentException("It has a row of another campaign");
        }
        return new Change(kind, id, now, json.required("childrenChanged").asBoolean());
    }

    private static <R extends Record> R childRow(RowTable<R> table, UUID parent, JsonNode json) {
        R row = JSON.treeToValue(json, table.type());
        if (!parent.equals(table.value(row, table.parentColumn()))) {
            throw new IllegalArgumentException("It has a child row of another row");
        }
        return row;
    }

    /** Only one of the statements the app itself sends: a file runs no SQL of its own. */
    private static LaterWrite statement(UUID campaign, JsonNode json) {
        LogStatement statement = LogStatement.of(json.required("statement").asString());
        if (statement == null) {
            throw new IllegalArgumentException("It has an unknown statement");
        }
        List<@Nullable Object> values = new ArrayList<>();
        json.required("values").forEach(value -> values.add(value(value)));
        if (!statement.isOf(campaign, values)) {
            throw new IllegalArgumentException("It has a statement of another campaign");
        }
        return LaterWrite.of(statement.sql(), values.toArray());
    }

    private static @Nullable Object value(JsonNode json) {
        if (json.isNull()) {
            return null;
        } else if (json.isObject()) {
            return json.has("uuid") ? uuid(json.get("uuid")) : OffsetDateTime.parse(json.required("time").asString());
        } else if (json.isBoolean()) {
            return json.asBoolean();
        }
        return json.isInt() ? (Object) json.asInt() : json.asString();
    }

    private static UUID uuid(JsonNode json) {
        return UUID.fromString(json.asString());
    }
}
