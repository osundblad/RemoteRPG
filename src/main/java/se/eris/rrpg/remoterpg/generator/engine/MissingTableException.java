package se.eris.rrpg.remoterpg.generator.engine;

import lombok.Getter;

@Getter
public class MissingTableException extends IllegalStateException {
    private final String tableName;

    public MissingTableException(String tableName) {
        super("No table with name [%s]".formatted(tableName));
        this.tableName = tableName;
    }

}
