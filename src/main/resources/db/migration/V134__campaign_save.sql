-- Which save of a campaign's play state the database holds: a random id, new with each save and written in its
-- transaction. What could not be written when the app stopped names the id it goes on from, so it is put back at the next
-- start only onto the campaign as the app left it, not onto a restored backup, say.
CREATE TABLE campaign_save (
    session_id UUID PRIMARY KEY REFERENCES game_session (id) ON DELETE CASCADE,
    save_id    UUID NOT NULL
);

INSERT INTO campaign_save (session_id, save_id)
SELECT id, gen_random_uuid()
FROM game_session;
