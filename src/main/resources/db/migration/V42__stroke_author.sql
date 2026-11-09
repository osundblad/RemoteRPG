-- Who drew a stroke, so everybody can clear their own drawings. Unknown (NULL) for strokes drawn before this.
ALTER TABLE stroke ADD COLUMN author_participant_id UUID;
