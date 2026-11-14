package se.eris.rrpg.remoterpg.generator.engine;

public class TableDepthException extends RuntimeException {
    public TableDepthException(String name, int maxDepth) {
        super("Table depth more than %d at [%s]".formatted(maxDepth, name));
    }
}
