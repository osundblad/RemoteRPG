package se.eris.rrpg.remoterpg.generator.engine.table;

import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;

import java.util.UUID;

public class TableEntryBase {
    private final String id;
    private final EvaluatableString result;

    public TableEntryBase(String id, EvaluatableString result) {
        this.id = id == null ? UUID.randomUUID().toString() : id;
        this.result = result;
    }

    public String id() {
        return id;
    }

    public EvaluatableString result() {
        return result;
    }
}
