-- The points between a wall's two ends, in order, as drawings keep theirs ("x0,y0,x1,y1,..."): a wall drawn freehand
-- is one wall that bends at each of them. Null for a straight wall, as every wall was before.
alter table wall add column bends text;
