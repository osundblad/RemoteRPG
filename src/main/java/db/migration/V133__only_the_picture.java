package db.migration;

import lombok.extern.slf4j.Slf4j;
import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.ImageData;
import se.eris.rrpg.remoterpg.service.PictureOnly;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

/**
 * Of a picture's file only the picture is stored: the campaigns' and the library's pictures stored before lose what
 * else their files say, as an uploaded one does.
 * <ul>
 *     <li>Two files of a campaign that become the same are kept once, and the pictures that showed the one show the
 *     other, as when the same file is uploaded twice.</li>
 *     <li>A picture whose size could not be read after it is left as it is, as is one with nothing to leave out, and
 *     one that cannot be cleaned: no picture may keep the server from starting.</li>
 * </ul>
 * They are cleaned with the app's own {@link PictureOnly} rather than a copy of it: a campaign's picture is looked up
 * by the hash of its bytes when it is uploaded again, so they have to be the bytes the app works out for it now. A
 * later change of what is kept comes with a migration of its own. One picture at a time is held in memory.
 */
@Slf4j
public class V133__only_the_picture extends BaseJavaMigration {

    @Override
    public void migrate(Context context) throws Exception {
        Connection connection = context.getConnection();
        for (UUID id : ids(connection, "SELECT id FROM image_data ORDER BY created_at, id")) {
            byte[] cleaned = cleaned(connection, "SELECT data FROM image_data WHERE id = ?", id);
            if (cleaned != null) {
                store(connection, id, cleaned);
            }
        }
        for (UUID id : ids(connection, "SELECT id FROM library_image ORDER BY created_at, id")) {
            byte[] cleaned = cleaned(connection, "SELECT data FROM library_image WHERE id = ?", id);
            if (cleaned != null) {
                try (PreparedStatement update = connection.prepareStatement(
                        "UPDATE library_image SET data = ? WHERE id = ?")) {
                    update.setBytes(1, cleaned);
                    update.setObject(2, id);
                    update.executeUpdate();
                }
            }
        }
    }

    /** Gives a campaign's bytes their new form, or the pictures that show them those the campaign has already. */
    private static void store(Connection connection, UUID id, byte[] data) throws SQLException {
        byte[] sha256 = ImageData.sha256(data);
        UUID same = null;
        try (PreparedStatement select = connection.prepareStatement("SELECT other.id FROM image_data other"
                + " JOIN image_data own ON own.session_id = other.session_id"
                + " WHERE own.id = ? AND other.sha256 = ?")) {
            select.setObject(1, id);
            select.setBytes(2, sha256);
            try (ResultSet row = select.executeQuery()) {
                if (row.next()) {
                    same = row.getObject(1, UUID.class);
                }
            }
        }
        if (same == null) {
            try (PreparedStatement update = connection.prepareStatement(
                    "UPDATE image_data SET data = ?, sha256 = ?, size = ? WHERE id = ?")) {
                update.setBytes(1, data);
                update.setBytes(2, sha256);
                update.setInt(3, data.length);
                update.setObject(4, id);
                update.executeUpdate();
            }
            return;
        }
        try (PreparedStatement update = connection.prepareStatement("UPDATE image SET data_id = ? WHERE data_id = ?");
             PreparedStatement delete = connection.prepareStatement("DELETE FROM image_data WHERE id = ?")) {
            update.setObject(1, same);
            update.setObject(2, id);
            update.executeUpdate();
            delete.setObject(1, id);
            delete.executeUpdate();
        }
    }

    /** What is kept of the picture; null when that is all of it, or it cannot be cleaned. */
    private static byte @Nullable [] cleaned(Connection connection, String sql, UUID id) throws SQLException {
        byte[] data = data(connection, sql, id);
        try {
            byte[] cleaned = PictureOnly.ofStored(data);
            return Arrays.equals(cleaned, data) ? null : cleaned;
        } catch (RuntimeException e) {
            log.warn("The picture {} is left as it is", id, e);
            return null;
        }
    }

    /** The bytes alone: the driver's own copies of them are let go of before they are cleaned. */
    private static byte[] data(Connection connection, String sql, UUID id) throws SQLException {
        try (PreparedStatement select = connection.prepareStatement(sql)) {
            select.setObject(1, id);
            try (ResultSet row = select.executeQuery()) {
                row.next();
                return row.getBytes(1);
            }
        }
    }

    private static List<UUID> ids(Connection connection, String sql) throws SQLException {
        List<UUID> ids = new ArrayList<>();
        try (Statement select = connection.createStatement(); ResultSet rows = select.executeQuery(sql)) {
            while (rows.next()) {
                ids.add(rows.getObject(1, UUID.class));
            }
        }
        return ids;
    }
}
