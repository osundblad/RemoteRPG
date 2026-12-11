-- Handouts: a picture and/or text the GM gives the players of a campaign (a letter, a map scrap, a portrait), on no
-- map. Hidden from the players until revealed, and then only to those it is for: every player (to_all), or those in
-- handout_player. shown_at is when it was last revealed or opened for the players (null: never).
CREATE TABLE handout (
    id          UUID PRIMARY KEY,
    session_id  UUID           NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    title       VARCHAR(100)   NOT NULL DEFAULT '',
    player_text VARCHAR(10000) NOT NULL DEFAULT '',
    gm_text     VARCHAR(10000) NOT NULL DEFAULT '',
    image_id    UUID,
    revealed    BOOLEAN        NOT NULL DEFAULT FALSE,
    to_all      BOOLEAN        NOT NULL DEFAULT TRUE,
    shown_at    TIMESTAMPTZ,
    created_at  TIMESTAMPTZ    NOT NULL
);
CREATE INDEX handout_session_idx ON handout (session_id);

-- The players a handout is for when it is not for every player; a player who leaves the campaign leaves its lists.
CREATE TABLE handout_player (
    handout_id     UUID NOT NULL REFERENCES handout (id) ON DELETE CASCADE,
    participant_id UUID NOT NULL REFERENCES participant (id) ON DELETE CASCADE,
    PRIMARY KEY (handout_id, participant_id)
);
CREATE INDEX handout_player_participant_idx ON handout_player (participant_id);
