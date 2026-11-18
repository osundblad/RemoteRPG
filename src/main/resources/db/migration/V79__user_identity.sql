-- The ways a user signs in (see AccessControl.md): Google, Discord or Telegram, each known by the provider's own id
-- for the account. One user may have several; signing in with any of them is the same user.
CREATE TABLE user_identity (
    id             UUID PRIMARY KEY,
    user_id        UUID         NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    provider       VARCHAR(16)  NOT NULL,
    subject        VARCHAR(255) NOT NULL,
    email          VARCHAR(320),
    email_verified BOOLEAN      NOT NULL DEFAULT FALSE,
    name           VARCHAR(255),
    created_at     TIMESTAMPTZ  NOT NULL,
    UNIQUE (provider, subject)
);
CREATE INDEX user_identity_user ON user_identity (user_id);
CREATE INDEX user_identity_email ON user_identity (email) WHERE email_verified;

-- Every user so far signed in with Google. Their emails count as verified once they sign in again.
INSERT INTO user_identity (id, user_id, provider, subject, email, email_verified, name, created_at)
SELECT gen_random_uuid(), id, 'GOOGLE', google_sub, email, FALSE, name, created_at FROM app_user;

ALTER TABLE app_user DROP COLUMN google_sub;
-- A user who signs in only with Telegram has no email.
ALTER TABLE app_user ALTER COLUMN email DROP NOT NULL;
