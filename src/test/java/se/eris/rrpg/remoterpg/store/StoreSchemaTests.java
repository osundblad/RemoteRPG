package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.store.Cascades.Action;
import se.eris.rrpg.remoterpg.store.Cascades.Rule;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The store's rows and cascades are the database's, as the migrations made it: what Hibernate's schema validation
 * checked for these tables. A migration that changes one of them fails here until the store follows.
 */
@ApplicationTest
class StoreSchemaTests {

    @Autowired
    private JdbcTemplate jdbc;

    private static List<RowTable<?>> tables() {
        List<RowTable<?>> tables = new ArrayList<>();
        for (Kind<?> kind : Kinds.ALL) {
            tables.add(kind.table());
            tables.addAll(kind.children());
        }
        return tables;
    }

    @Test
    void everyTableHasTheColumnsOfItsRows() {
        for (RowTable<?> table : tables()) {
            List<String> columns = jdbc.queryForList("select column_name from information_schema.columns "
                    + "where table_schema = current_schema() and table_name = ?", String.class, table.name());
            assertThat(columns).as(table.name()).containsExactlyInAnyOrderElementsOf(table.columns());
        }
    }

    @Test
    void theCascadesAreTheForeignKeysOfTheMigrations() {
        Set<String> names = new HashSet<>();
        tables().forEach(table -> names.add(table.name()));
        // Only the store's tables: others may have keys the store has nothing to do with (an image's bytes, which
        // refuse to go while a picture shows them).
        Set<Rule> actual = new HashSet<>(jdbc.query("""
                select kcu.table_name, kcu.column_name, ccu.table_name as parent, rc.delete_rule
                from information_schema.referential_constraints rc
                join information_schema.key_column_usage kcu
                  on kcu.constraint_name = rc.constraint_name and kcu.constraint_schema = rc.constraint_schema
                join information_schema.constraint_column_usage ccu
                  on ccu.constraint_name = rc.constraint_name and ccu.constraint_schema = rc.constraint_schema
                where rc.constraint_schema = current_schema()
                """, (rs, _) -> names.contains(rs.getString(1))
                ? new Rule(rs.getString(1), rs.getString(2), rs.getString(3),
                        Action.valueOf(rs.getString(4).replace(' ', '_')))
                : null)
                .stream().filter(Objects::nonNull).toList());

        Set<Rule> expected = new HashSet<>(Cascades.RULES);
        for (Kind<?> kind : Kinds.ALL) {
            if (kind.table().columns().contains("session_id")) {
                // Everything goes with its campaign: the store drops the campaign as a whole.
                expected.add(new Rule(kind.table().name(), "session_id", "game_session", Action.CASCADE));
            }
            for (RowTable<?> child : kind.children()) {
                // Child rows go with their thing, which keeps them.
                expected.add(new Rule(child.name(), child.parentColumn(), kind.table().name(), Action.CASCADE));
            }
        }
        // A deleted user's campaigns and places in others go before the user (AccountDeletion), an offer to them with
        // their place, so these do nothing the store must follow.
        expected.add(new Rule("game_session", "owner_user_id", "app_user", Action.SET_NULL));
        expected.add(new Rule("game_session", "offered_to_user_id", "app_user", Action.SET_NULL));
        expected.add(new Rule("participant", "user_id", "app_user", Action.SET_NULL));

        assertThat(actual).containsExactlyInAnyOrderElementsOf(expected);
    }
}
