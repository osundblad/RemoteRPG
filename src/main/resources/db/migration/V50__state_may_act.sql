-- Whether a PC/NPC in the state may act: on a map with turns and states, one in a state that keeps it from acting is
-- marked as having acted. Existing campaigns keep their states acting, except those with the default stunned,
-- paralyzed and dead icons.
ALTER TABLE campaign_state ADD COLUMN may_act BOOLEAN NOT NULL DEFAULT TRUE;
UPDATE campaign_state SET may_act = FALSE WHERE icon IN ('stunned', 'paralyzed', 'dead');
