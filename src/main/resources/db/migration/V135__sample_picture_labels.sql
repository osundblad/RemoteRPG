-- The image library's labels on the sample pictures that come with the app. The samples are files in the app, not rows,
-- so each is known by its key (its file's name). A release that takes a sample away deletes its rows here.
CREATE TABLE sample_picture_label (
    sample_key VARCHAR(61) NOT NULL,
    label_id UUID NOT NULL REFERENCES library_label (id) ON DELETE CASCADE,
    PRIMARY KEY (sample_key, label_id)
);
CREATE INDEX sample_picture_label_label ON sample_picture_label (label_id);

-- A server with no labels at all gets a few to start with, on the samples. They are labels as any other: an admin may
-- rename, take off and delete them. A server that has labels keeps to its own.
WITH starter (label, sample) AS (
    VALUES ('hero', 'barbarian-warrior'),
           ('hero', 'dwarf-fighter'),
           ('hero', 'elf-ranger'),
           ('hero', 'female-amazon'),
           ('hero', 'female-wizard'),
           ('hero', 'halfling-rogue'),
           ('hero', 'human-warrior'),
           ('hero', 'male-elf'),
           ('hero', 'wizard'),
           ('goblin', 'goblin-archer'),
           ('goblin', 'goblin-chief'),
           ('goblin', 'goblin-rogue'),
           ('undead', 'ghoul'),
           ('undead', 'skeleton'),
           ('undead', 'zombie'),
           ('spirit', 'forest-spirit'),
           ('animal', 'cow'),
           ('animal', 'dog-retriever'),
           ('animal', 'dog-shepherd'),
           ('animal', 'dog-sighthound'),
           ('animal', 'dog-terrier'),
           ('animal', 'horse-black'),
           ('animal', 'horse-brown'),
           ('animal', 'horse-gray'),
           ('animal', 'horse-white'),
           ('dog', 'dog-retriever'),
           ('dog', 'dog-shepherd'),
           ('dog', 'dog-sighthound'),
           ('dog', 'dog-terrier'),
           ('horse', 'horse-black'),
           ('horse', 'horse-brown'),
           ('horse', 'horse-gray'),
           ('horse', 'horse-white'),
           ('map', 'river-crossing')
), created AS (
    INSERT INTO library_label (id, name, created_at)
    SELECT gen_random_uuid(), label, now()
    FROM (SELECT DISTINCT label FROM starter) labels
    WHERE NOT EXISTS (SELECT 1 FROM library_label)
    RETURNING id, name
)
INSERT INTO sample_picture_label (sample_key, label_id)
SELECT starter.sample, created.id
FROM starter JOIN created ON created.name = starter.label;
