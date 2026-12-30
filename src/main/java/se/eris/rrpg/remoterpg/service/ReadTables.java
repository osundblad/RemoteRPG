package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;

import java.util.AbstractList;
import java.util.List;
import java.util.RandomAccess;

/**
 * Tables as read, of one project or several, with how large they count as ({@link TableSizes}): that of the tables that
 * are in memory, whatever became of the projects since. It holds on to the lists they came from, which others who roll
 * on a large project share for as long as somebody has them ({@link ParsedTables}).
 */
final class ReadTables extends AbstractList<Table> implements RandomAccess {

    private final List<Table> tables;
    private final long size;
    @SuppressWarnings({"unused", "FieldCanBeLocal"}) // held, not read
    private final List<List<Table>> from;

    ReadTables(List<Table> tables, long size) {
        this(tables, size, List.of());
    }

    ReadTables(List<Table> tables, long size, List<List<Table>> from) {
        this.tables = List.copyOf(tables);
        this.size = size;
        this.from = List.copyOf(from);
    }

    /** How large the tables count as; nothing for a list made in another way. */
    static long sizeOf(List<Table> tables) {
        return tables instanceof ReadTables read ? read.size : 0;
    }

    @Override
    public @NonNull Table get(int index) {
        return tables.get(index);
    }

    @Override
    public int size() {
        return tables.size();
    }
}
