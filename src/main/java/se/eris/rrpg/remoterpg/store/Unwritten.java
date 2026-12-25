package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import tools.jackson.core.json.JsonWriteFeature;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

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
     * What was not written of a campaign.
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
    }

    /** A save: its id, and how many of the first statements that waited it sent. */
    record Attempt(UUID save, int statements) {
    }

    Unwritten {
        campaigns = List.copyOf(campaigns);
    }

    /** How many changes and statements there are. */
    int size() {
        return campaigns.stream().mapToInt(OfCampaign::size).sum();
    }

    @NonNull String toJson() {
        Map<String, Object> all = new LinkedHashMap<>();
        all.put("format", FORMAT);
        all.put("schema", schema);
        all.put("campaigns", campaigns.stream().map(Unwritten::json).toList());
        return JSON.writeValueAsString(all);
    }

    private static Map<String, Object> json(OfCampaign of) {
        Map<String, Object> json = new LinkedHashMap<>();
        json.put("campaign", of.campaign());
        json.put("saved", of.saved());
        json.put("maybe", of.maybe());
        json.put("next", of.next());
        json.put("changes", of.changes().stream().map(Unwritten::json).toList());
        json.put("statements", of.statements().stream().map(Unwritten::json).toList());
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
     * What a file holds.
     *
     * @throws IllegalArgumentException when it is not all as this version of the app writes it
     */
    static @NonNull Unwritten fromJson(String text) {
        try {
            JsonNode all = JSON.readTree(text);
            if (!all.isObject() || all.path("format").asInt(0) != FORMAT) {
                throw new IllegalArgumentException("It is from another version of the app");
            }
            List<OfCampaign> campaigns = new ArrayList<>();
            for (JsonNode of : all.required("campaigns")) {
                campaigns.add(campaign(of));
            }
            return new Unwritten(all.required("schema").asString(null), campaigns);
        } catch (IllegalArgumentException e) {
            throw e;
        } catch (RuntimeException e) {
            // Without what it says, which may quote the players' texts
            throw new IllegalArgumentException("It cannot be read (" + e.getClass().getSimpleName() + ")");
        }
    }

    private static OfCampaign campaign(JsonNode json) {
        List<Attempt> maybe = new ArrayList<>();
        json.required("maybe").forEach(attempt -> maybe.add(JSON.treeToValue(attempt, Attempt.class)));
        List<Change> changes = new ArrayList<>();
        json.required("changes").forEach(change -> changes.add(change(change)));
        List<LaterWrite> statements = new ArrayList<>();
        json.required("statements").forEach(statement -> statements.add(statement(statement)));
        JsonNode saved = json.required("saved");
        return new OfCampaign(uuid(json.required("campaign")), saved.isNull() ? null : uuid(saved), maybe,
                uuid(json.required("next")), changes, statements);
    }

    private static Change change(JsonNode json) {
        String table = json.required("table").asString();
        Kind<?> kind = Kinds.ALL.stream().filter(k -> k.table().name().equals(table)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("It has a row of an unknown table"));
        UUID id = uuid(json.required("id"));
        JsonNode row = json.required("row");
        if (row.isNull()) {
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
                rows.add(JSON.treeToValue(child, kind.children().get(i).type()));
            }
            children.add(rows);
        }
        Stored now = new Stored(JSON.treeToValue(row, kind.table().type()), children);
        if (!id.equals(kind.id(now))) {
            throw new IllegalArgumentException("It has a row with the id of another");
        }
        return new Change(kind, id, now, json.required("childrenChanged").asBoolean());
    }

    /** Only one of the statements the app itself sends: a file runs no SQL of its own. */
    private static LaterWrite statement(JsonNode json) {
        LogStatement statement = LogStatement.of(json.required("statement").asString());
        if (statement == null) {
            throw new IllegalArgumentException("It has an unknown statement");
        }
        List<@Nullable Object> values = new ArrayList<>();
        json.required("values").forEach(value -> values.add(value(value)));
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
