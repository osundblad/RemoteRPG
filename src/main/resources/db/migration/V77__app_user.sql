-- People who sign in with Google (see AccessControl.md). Known by Google's stable account id; the email and name are
-- as Google last gave them. A new user is PENDING until an admin approves them; BLOCKED users cannot sign in.
-- Superadmins are named in configuration, not here.
CREATE TABLE app_user (
    id                UUID PRIMARY KEY,
    google_sub        VARCHAR(255) NOT NULL UNIQUE,
    email             VARCHAR(320) NOT NULL,
    name              VARCHAR(255),
    status            VARCHAR(16)  NOT NULL,
    admin             BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at        TIMESTAMPTZ  NOT NULL,
    last_signed_in_at TIMESTAMPTZ  NOT NULL
);
