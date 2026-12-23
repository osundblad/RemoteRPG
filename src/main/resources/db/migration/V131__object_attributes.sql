-- What only some objects have (ObjectAttributes), such as the tags that say where stairs lead: JSON, so something new
-- needs no column of its own. Null for an ordinary object, as every object is until now.
ALTER TABLE map_object ADD COLUMN attributes TEXT;
