-- The HTTP sessions are kept as JSON from now on (SessionAttributeJson): those kept before, as Java serialization,
-- read as none, so they go, rather than being read again and refused on every request until they run out. Everybody
-- signed in signs in again. The attributes go with their sessions (ON DELETE CASCADE).
DELETE FROM SPRING_SESSION;
