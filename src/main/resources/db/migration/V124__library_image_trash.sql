-- A library picture an admin deleted waits in the trash for 7 days, where it can be restored; then it is deleted for
-- good. Null while it is in the library.
ALTER TABLE library_image ADD COLUMN trashed_at TIMESTAMPTZ;
CREATE INDEX library_image_trashed ON library_image (trashed_at) WHERE trashed_at IS NOT NULL;
