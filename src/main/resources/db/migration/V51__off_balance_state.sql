-- Off balance joins the default PC/NPC states; existing campaigns get it at the end of their list, unless they
-- already have a state of that name or the most states a campaign may have (24).
INSERT INTO campaign_state (id, session_id, name, icon, has_duration, may_act, sort_order)
SELECT gen_random_uuid(), s.id, 'Off balance', 'off-balance', TRUE, TRUE,
       COALESCE((SELECT MAX(c.sort_order) + 1 FROM campaign_state c WHERE c.session_id = s.id), 0)
FROM game_session s
WHERE NOT EXISTS (SELECT 1 FROM campaign_state c WHERE c.session_id = s.id AND LOWER(c.name) = 'off balance')
  AND (SELECT COUNT(*) FROM campaign_state c WHERE c.session_id = s.id) < 24;
