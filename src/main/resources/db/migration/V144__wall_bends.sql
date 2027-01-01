-- The points between a wall's two ends, in order, as drawings keep theirs ("x0,y0,x1,y1,..."): a wall drawn freehand
-- is one wall that bends at each of them. Null for a straight wall, as every wall was before.
alter table wall add column bends text;

-- The freehand wall a wall is a piece of, or a secret door is in, once that was cut: the id it had while it was whole.
-- A secret door not found yet is shown to the players in the look of that wall. Null for all others.
alter table wall add column curve_id uuid;
