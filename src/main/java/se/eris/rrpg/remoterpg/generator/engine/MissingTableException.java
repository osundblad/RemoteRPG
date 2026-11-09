package se.eris.rrpg.remoterpg.generator.engine;

public class MissingTableException extends IllegalStateException {
    private final String tableName;

    public MissingTableException(String tableName) {
        super("No table with name [%s]".formatted(tableName));
        this.tableName = tableName;
    }

    public String getTableName() {
        return tableName;
    }
}
