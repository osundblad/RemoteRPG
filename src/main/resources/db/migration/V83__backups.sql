-- The nightly database backups (see backup/backup.sh and README, "Backups"): one row, with where superadmins chose to
-- keep them and what the backup container last did. The app writes the destination and a request for a backup now;
-- the backup container writes the rest.
CREATE TABLE backup_state (
    id                     INT PRIMARY KEY CHECK (id = 1),
    destination            VARCHAR(20) NOT NULL DEFAULT 'GOOGLE_DRIVE' CHECK (destination IN ('GOOGLE_DRIVE', 'LOCAL')),
    requested_at           TIMESTAMP WITH TIME ZONE,
    google_drive_available BOOLEAN,
    seen_at                TIMESTAMP WITH TIME ZONE,
    last_started_at        TIMESTAMP WITH TIME ZONE,
    last_finished_at       TIMESTAMP WITH TIME ZONE,
    last_succeeded         BOOLEAN,
    last_destination       VARCHAR(20),
    last_file              VARCHAR(255),
    last_size              BIGINT,
    last_message           VARCHAR(1000)
);

INSERT INTO backup_state (id) VALUES (1);
