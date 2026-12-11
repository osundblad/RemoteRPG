-- A campaign's Discord channel: the channel webhook its GM pasted on the Campaign page, which the server posts to (a
-- session starting, a handout opened for the players, an away player's turn). The webhook's token is a secret, as
-- anybody with it can post in the channel: it is kept here only, never sent to the players nor put in campaign files.
-- thread_id is the thread of the channel it posts in (null: the channel itself); webhook_name the webhook's name in
-- Discord when it was connected. last_posted_at, last_failed_at and last_failure tell the GM how posting goes;
-- stopped_at is when Discord said the webhook is gone (deleted in Discord), after which nothing is posted until the GM
-- connects one again. Gone with its campaign.
CREATE TABLE discord_link
(
    session_id     UUID PRIMARY KEY REFERENCES game_session (id) ON DELETE CASCADE,
    webhook_id     VARCHAR(30)  NOT NULL,
    webhook_token  VARCHAR(200) NOT NULL,
    thread_id      VARCHAR(30),
    webhook_name   VARCHAR(100) NOT NULL,
    connected_at   TIMESTAMPTZ  NOT NULL,
    last_posted_at TIMESTAMPTZ,
    last_failed_at TIMESTAMPTZ,
    last_failure   VARCHAR(300),
    stopped_at     TIMESTAMPTZ
);
