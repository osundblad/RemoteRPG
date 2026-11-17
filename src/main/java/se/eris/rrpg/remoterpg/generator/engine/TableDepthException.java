package se.eris.rrpg.remoterpg.generator.engine;

/** A table nested too deep, usually one that keeps rolling itself; reported to the user like any other table error. */
public class TableDepthException extends IllegalStateException {
    public TableDepthException(String name, int maxDepth) {
        super("Table depth more than %d at [%s]".formatted(maxDepth, name));
    }
}
