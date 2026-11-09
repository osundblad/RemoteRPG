-- PC/NPC states (stunned, prone, ...): every campaign has its own list, and tokens carry the ones that apply to them,
-- optionally for a number of turns. Shown and set only on maps that have states switched on.
CREATE TABLE campaign_state
(
    id           UUID PRIMARY KEY,
    session_id   UUID         NOT NULL REFERENCES game_session (id) ON DELETE CASCADE,
    name         VARCHAR(40)  NOT NULL,
    icon         VARCHAR(40)  NOT NULL,
    has_duration BOOLEAN      NOT NULL,
    sort_order   INT          NOT NULL
);
CREATE INDEX campaign_state_session ON campaign_state (session_id);

CREATE TABLE token_state
(
    token_id   UUID NOT NULL REFERENCES token (id) ON DELETE CASCADE,
    state_id   UUID NOT NULL REFERENCES campaign_state (id) ON DELETE CASCADE,
    turns_left INT,
    PRIMARY KEY (token_id, state_id)
);

ALTER TABLE game_map ADD COLUMN states_enabled BOOLEAN NOT NULL DEFAULT FALSE;

INSERT INTO campaign_state (id, session_id, name, icon, has_duration, sort_order)
SELECT gen_random_uuid(), s.id, d.name, d.icon, d.has_duration, d.sort_order
FROM game_session s
         CROSS JOIN (VALUES ('Stunned', 'stunned', TRUE, 0),
                            ('Prone', 'prone', TRUE, 1),
                            ('Blind', 'blind', TRUE, 2),
                            ('Paralyzed', 'paralyzed', TRUE, 3),
                            ('Dead', 'dead', FALSE, 4)) AS d (name, icon, has_duration, sort_order);
