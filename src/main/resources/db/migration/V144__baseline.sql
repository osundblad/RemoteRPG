-- The database as the migrations V1 to V144 made it, in one step: what a new database starts from. A database that ran
-- those one by one has all of this; the app then notes in its history that it starts from here (BaselinedHistory), and
-- Flyway leaves this file out. The migrations themselves are in git's history, at the tag deployed-20270102-083735.
-- As pg_dump writes a schema: the tables, then their keys, indexes and foreign keys. Later changes are migrations of
-- their own, from V145 on; this file is never changed.

CREATE TABLE app_user (
    id uuid NOT NULL,
    email character varying(320),
    name character varying(255),
    status character varying(16) NOT NULL,
    admin boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone NOT NULL,
    last_signed_in_at timestamp with time zone NOT NULL,
    display_name character varying(50) NOT NULL,
    times_blocked integer DEFAULT 0 NOT NULL,
    settings text,
    display_name_key text NOT NULL
);

CREATE TABLE background_design (
    map_id uuid NOT NULL,
    image_id uuid,
    design text NOT NULL,
    updated_at timestamp with time zone NOT NULL
);

CREATE TABLE backup_state (
    id integer NOT NULL,
    destination character varying(20) DEFAULT 'GOOGLE_DRIVE'::character varying NOT NULL,
    requested_at timestamp with time zone,
    google_drive_available boolean,
    seen_at timestamp with time zone,
    last_started_at timestamp with time zone,
    last_finished_at timestamp with time zone,
    last_succeeded boolean,
    last_destination character varying(20),
    last_file character varying(255),
    last_size bigint,
    last_message character varying(1000),
    CONSTRAINT backup_state_destination_check CHECK (((destination)::text = ANY ((ARRAY['GOOGLE_DRIVE'::character varying, 'LOCAL'::character varying])::text[]))),
    CONSTRAINT backup_state_id_check CHECK ((id = 1))
);

CREATE TABLE calendar_feed (
    id uuid NOT NULL,
    token character varying(64) NOT NULL,
    user_id uuid,
    participant_id uuid,
    created_at timestamp with time zone NOT NULL,
    replaced_at timestamp with time zone,
    google_fetched_at timestamp with time zone,
    other_fetched_at timestamp with time zone,
    times_blocked integer DEFAULT 0 NOT NULL,
    place_user_id uuid,
    CONSTRAINT calendar_feed_whose CHECK (((user_id IS NULL) <> (participant_id IS NULL)))
);

CREATE TABLE campaign_creature (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    name character varying(40) NOT NULL,
    form text NOT NULL,
    description text,
    size double precision DEFAULT 1 NOT NULL,
    color character varying(9) NOT NULL,
    image_id uuid,
    source_project_id uuid,
    source_form character varying(100)
);

CREATE TABLE campaign_gear (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    name character varying(40) NOT NULL,
    effects text NOT NULL,
    sort_order integer NOT NULL,
    weapon_stats text
);

-- Which save of a campaign's play state the database holds: a random id, new with each save and written in its
-- transaction. What could not be written when the app stopped names the id it goes on from, so it is put back at the next
-- start only onto the campaign as the app left it, not onto a restored backup, say.
CREATE TABLE campaign_save (
    session_id uuid NOT NULL,
    save_id uuid NOT NULL
);

CREATE TABLE campaign_skill (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    name character varying(40) NOT NULL,
    is_group boolean NOT NULL,
    sort_order integer NOT NULL
);

CREATE TABLE campaign_stat (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    name character varying(40) NOT NULL,
    abbreviation character varying(8) NOT NULL,
    sort_order integer NOT NULL
);

CREATE TABLE campaign_state (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    name character varying(40) NOT NULL,
    icon character varying(40) NOT NULL,
    has_duration boolean NOT NULL,
    sort_order integer NOT NULL,
    may_act boolean DEFAULT true NOT NULL,
    counts_at text DEFAULT 'NEW_ROUND'::text NOT NULL
);

CREATE TABLE character_location_hp (
    character_id uuid NOT NULL,
    location_id uuid NOT NULL,
    max_hp integer NOT NULL,
    current_hp integer NOT NULL,
    ap integer DEFAULT 0 NOT NULL
);

CREATE TABLE character_sheet (
    character_id uuid NOT NULL,
    session_id uuid NOT NULL,
    total_hp_max integer,
    total_hp_current integer,
    total_ap integer DEFAULT 0 NOT NULL,
    hit_location_table_id uuid,
    source text,
    data text
);

CREATE TABLE character_stat (
    character_id uuid NOT NULL,
    stat_id uuid NOT NULL,
    value integer NOT NULL,
    modifier integer DEFAULT 0 NOT NULL
);

CREATE TABLE clock (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    name character varying(100) DEFAULT ''::character varying NOT NULL,
    segments integer DEFAULT 4 NOT NULL,
    filled integer DEFAULT 0 NOT NULL,
    kind character varying(10) DEFAULT 'DANGER'::character varying NOT NULL,
    shown boolean DEFAULT false NOT NULL,
    pinned boolean DEFAULT false NOT NULL,
    players_fill boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone NOT NULL
);

CREATE TABLE dice_roll (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    at timestamp with time zone NOT NULL,
    participant_id uuid,
    hidden boolean NOT NULL,
    roll jsonb NOT NULL,
    deleted_at timestamp with time zone
);

CREATE TABLE discord_link (
    session_id uuid NOT NULL,
    webhook_id character varying(30) NOT NULL,
    webhook_token character varying(200) NOT NULL,
    thread_id character varying(30),
    webhook_name character varying(100) NOT NULL,
    connected_at timestamp with time zone NOT NULL,
    last_posted_at timestamp with time zone,
    last_failed_at timestamp with time zone,
    last_failure character varying(300),
    stopped_at timestamp with time zone
);

CREATE TABLE fight (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    map_id uuid NOT NULL,
    started_at timestamp with time zone NOT NULL,
    ended_at timestamp with time zone,
    deleted_at timestamp with time zone
);

CREATE TABLE fight_log_line (
    seq bigint NOT NULL,
    fight_id uuid NOT NULL,
    at timestamp with time zone NOT NULL,
    round integer NOT NULL,
    text character varying(400) NOT NULL,
    gm_only boolean NOT NULL
);

CREATE SEQUENCE fight_log_line_seq_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE fight_log_line_seq_seq OWNED BY fight_log_line.seq;

CREATE TABLE fog_state (
    visible bytea NOT NULL,
    explored bytea NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    map_id uuid NOT NULL,
    seen_walls bytea DEFAULT '\x'::bytea NOT NULL,
    dim bytea
);

CREATE TABLE game_map (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    name character varying(50) NOT NULL,
    map_image_id uuid,
    world_width integer DEFAULT 2100 NOT NULL,
    world_height integer DEFAULT 1400 NOT NULL,
    revealed boolean DEFAULT false NOT NULL,
    sort_order integer NOT NULL,
    created_at timestamp with time zone NOT NULL,
    origin_x integer DEFAULT 0 NOT NULL,
    origin_y integer DEFAULT 0 NOT NULL,
    turn integer DEFAULT 1 NOT NULL,
    combat text,
    rules text NOT NULL
);

CREATE TABLE game_session (
    id uuid NOT NULL,
    name character varying(100) NOT NULL,
    join_code character varying(16) NOT NULL,
    created_at timestamp with time zone NOT NULL,
    rules text NOT NULL,
    owner_user_id uuid,
    sheet_layout text,
    sheet_panel_layout text,
    game_time text,
    trashed_at timestamp with time zone,
    trashed_by_admin boolean DEFAULT false NOT NULL,
    offered_to_user_id uuid,
    owner_left_at timestamp with time zone
);

CREATE TABLE generator_form (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    name character varying(100) NOT NULL,
    content text NOT NULL,
    updated_at timestamp with time zone NOT NULL
);

CREATE TABLE generator_project (
    id uuid NOT NULL,
    owner character varying(320) CONSTRAINT generator_project_owner_email_not_null NOT NULL,
    owner_name character varying(100) NOT NULL,
    name character varying(100) NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    is_public boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL
);

-- size_once_read: how large the table counts as for what may be read at once, worked out by the database whenever the table
-- is saved: a twelfth of the memory it takes once read, at the most, or the bytes of its text when that is more. Read, an
-- object takes at most about 150 bytes besides its texts, and a text about 140 besides its characters: 70 for each quote
-- around it. A result is kept in the parts its dollar signs divide it into (see ResultTemplate), which take at most about
-- 140 for each. Tables are stored without spaces, and a quote within a text has a backslash before it, so an object begins
-- with {" or is {}. TableMemoryTests measures it. A table still to be fixed (with a problem) is not read, so it counts as
-- its text.
CREATE TABLE generator_table (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    name character varying(100) NOT NULL,
    content text NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    problem text,
    size_once_read bigint GENERATED ALWAYS AS (
CASE
    WHEN (problem IS NOT NULL) THEN (octet_length(content))::bigint
    ELSE GREATEST((octet_length(content))::bigint, (((((octet_length(content) + ((70)::bigint * (octet_length(content) - octet_length(replace(content, '"'::text, ''::text))))) + ((140)::bigint * (octet_length(content) - octet_length(replace(content, '$'::text, ''::text))))) + ((75)::bigint * (octet_length(content) - octet_length(replace(content, '{"'::text, ''::text))))) + ((75)::bigint * (octet_length(content) - octet_length(replace(content, '{}'::text, ''::text))))) / 12))
END) STORED NOT NULL
);

CREATE TABLE handout (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    title character varying(100) DEFAULT ''::character varying NOT NULL,
    player_text character varying(10000) DEFAULT ''::character varying NOT NULL,
    gm_text character varying(10000) DEFAULT ''::character varying NOT NULL,
    image_id uuid,
    revealed boolean DEFAULT false NOT NULL,
    to_all boolean DEFAULT true NOT NULL,
    shown_at timestamp with time zone,
    created_at timestamp with time zone NOT NULL,
    recap_of timestamp with time zone,
    discord_post boolean DEFAULT false NOT NULL
);

CREATE TABLE handout_player (
    handout_id uuid NOT NULL,
    participant_id uuid NOT NULL
);

CREATE TABLE hit_location (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    name character varying(40) NOT NULL,
    sort_order integer NOT NULL,
    box_x double precision,
    box_y double precision,
    box_w double precision,
    box_h double precision,
    location_number integer NOT NULL,
    table_id uuid CONSTRAINT hit_location_table_id_not_null1 NOT NULL,
    rolls text NOT NULL
);

CREATE TABLE hit_location_table (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    name character varying(40) NOT NULL,
    sort_order integer NOT NULL,
    total_box_x double precision,
    total_box_y double precision,
    total_box_w double precision,
    total_box_h double precision,
    roll_box_x double precision,
    roll_box_y double precision,
    roll_box_w double precision,
    roll_box_h double precision,
    rolls text NOT NULL
);

CREATE TABLE home_notice (
    id uuid NOT NULL,
    level character varying(16) NOT NULL,
    text character varying(500) NOT NULL,
    put_up_at timestamp with time zone NOT NULL,
    take_down_at timestamp with time zone,
    CONSTRAINT home_notice_level_check CHECK (((level)::text = ANY ((ARRAY['CRITICAL'::character varying, 'WARNING'::character varying, 'INFO'::character varying])::text[])))
);

CREATE TABLE image (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    content_type character varying(100) NOT NULL,
    created_at timestamp with time zone NOT NULL,
    name character varying(100) DEFAULT 'image'::character varying NOT NULL,
    type character varying(16) DEFAULT 'TOKEN'::character varying NOT NULL,
    folder character varying(255) DEFAULT ''::character varying NOT NULL,
    library_image_id uuid,
    floor boolean DEFAULT false NOT NULL,
    builtin character varying(40),
    data_id uuid CONSTRAINT image_data_id_not_null1 NOT NULL
);

-- The bytes of a campaign's pictures, each kept once however many of its pictures show them: an image row is a picture (its
-- name, folder and type, and the id everything that shows it refers to), image_data what it shows. sha256 finds the bytes
-- of an upload the campaign has already; size is the bytes' length, so a list of pictures shows it without reading them.
-- Bytes go with the last picture that shows them. No foreign key to game_session, as image has none: a campaign's are
-- deleted with it.
CREATE TABLE image_data (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    sha256 bytea NOT NULL,
    size integer NOT NULL,
    data bytea NOT NULL,
    created_at timestamp with time zone NOT NULL
);
-- Pictures are read a piece at a time as they are sent (PicturePieces). Postgres finds a piece at once in bytes stored as
-- they are, but unpacks compressed ones from their start for every piece; picture files are compressed already.
ALTER TABLE ONLY image_data ALTER COLUMN data SET STORAGE EXTERNAL;

CREATE TABLE library_image (
    id uuid NOT NULL,
    name character varying(100) NOT NULL,
    content_type character varying(50) NOT NULL,
    data bytea NOT NULL,
    width integer,
    height integer,
    uploaded_by uuid,
    created_at timestamp with time zone NOT NULL,
    trashed_at timestamp with time zone,
    sha256 bytea GENERATED ALWAYS AS (sha256(data)) STORED NOT NULL
);
ALTER TABLE ONLY library_image ALTER COLUMN data SET STORAGE EXTERNAL;

CREATE TABLE library_image_label (
    image_id uuid NOT NULL,
    label_id uuid NOT NULL
);

CREATE TABLE library_label (
    id uuid NOT NULL,
    name character varying(50) NOT NULL,
    created_at timestamp with time zone NOT NULL
);

CREATE TABLE map_floor (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    map_id uuid NOT NULL,
    name character varying(50) NOT NULL,
    points text NOT NULL,
    image_id uuid NOT NULL,
    tile_squares double precision NOT NULL,
    rotation double precision DEFAULT 0 NOT NULL,
    offset_x double precision DEFAULT 0 NOT NULL,
    offset_y double precision DEFAULT 0 NOT NULL,
    soft_edge double precision DEFAULT 0 NOT NULL,
    opacity double precision DEFAULT 1 NOT NULL,
    stack_order integer NOT NULL,
    created_at timestamp with time zone NOT NULL
);

CREATE TABLE map_object (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    map_id uuid NOT NULL,
    name character varying(50) NOT NULL,
    image_id uuid,
    x double precision NOT NULL,
    y double precision NOT NULL,
    width double precision NOT NULL,
    height double precision NOT NULL,
    rotation double precision DEFAULT 0 NOT NULL,
    players_can_move boolean DEFAULT false NOT NULL,
    revealed boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone NOT NULL,
    stack_order integer DEFAULT 0 NOT NULL,
    blocks_vision boolean DEFAULT false NOT NULL,
    round boolean DEFAULT false NOT NULL,
    color character varying(9) DEFAULT '#808080'::character varying NOT NULL,
    description character varying(2000) DEFAULT ''::character varying NOT NULL,
    vision_limit integer,
    opacity double precision DEFAULT 1 NOT NULL,
    overhead_image_id uuid,
    locked boolean DEFAULT false NOT NULL,
    light text,
    attributes text
);

CREATE TABLE note (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    map_id uuid NOT NULL,
    title character varying(100) DEFAULT ''::character varying NOT NULL,
    player_text character varying(10000) DEFAULT ''::character varying NOT NULL,
    gm_text character varying(10000) DEFAULT ''::character varying NOT NULL,
    x double precision NOT NULL,
    y double precision NOT NULL,
    revealed boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone NOT NULL
);

-- Rejoin keys are kept only as their SHA-256 (64 hex characters), so a copy of the database, such as a backup, cannot be
-- used to come back as anybody.
CREATE TABLE participant (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    display_name character varying(50) NOT NULL,
    role character varying(10) NOT NULL,
    created_at timestamp with time zone NOT NULL,
    user_id uuid,
    rejoin_key_hash character varying(64) NOT NULL,
    archived_at timestamp with time zone
);

CREATE TABLE planned_session (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    starts_at timestamp with time zone NOT NULL,
    minutes integer NOT NULL,
    time_zone character varying(64) NOT NULL,
    note character varying(200),
    moved_from timestamp with time zone,
    cancelled_at timestamp with time zone,
    sequence integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone NOT NULL,
    changed_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    day_reminded_at timestamp with time zone,
    hours_reminded_at timestamp with time zone
);

CREATE TABLE planned_session_absent (
    planned_session_id uuid NOT NULL,
    participant_id uuid NOT NULL
);

-- The image library's labels on the sample pictures that come with the app. The samples are files in the app, not rows, so
-- each is known by its key (its file's name). A release that takes a sample away deletes its rows here.
CREATE TABLE sample_picture_label (
    sample_key character varying(61) NOT NULL,
    label_id uuid NOT NULL
);

CREATE TABLE server_limits (
    id integer NOT NULL,
    changed text DEFAULT '{}'::text NOT NULL,
    CONSTRAINT server_limits_id_check CHECK ((id = 1))
);

CREATE TABLE spring_session (
    primary_id character(36) NOT NULL,
    session_id character(36) NOT NULL,
    creation_time bigint NOT NULL,
    last_access_time bigint NOT NULL,
    max_inactive_interval integer NOT NULL,
    expiry_time bigint NOT NULL,
    principal_name character varying(100)
);

CREATE TABLE spring_session_attributes (
    session_primary_id character(36) NOT NULL,
    attribute_name character varying(200) NOT NULL,
    attribute_bytes bytea NOT NULL
);

CREATE TABLE stroke (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    color character varying(9) NOT NULL,
    width double precision NOT NULL,
    points text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    player_drawn boolean DEFAULT false NOT NULL,
    map_id uuid NOT NULL,
    author_participant_id uuid
);

CREATE TABLE token (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    type character varying(10) NOT NULL,
    label character varying(50) NOT NULL,
    x double precision NOT NULL,
    y double precision NOT NULL,
    color character varying(9) NOT NULL,
    owner_participant_id uuid,
    image_id uuid,
    created_at timestamp with time zone NOT NULL,
    vision_radius integer DEFAULT 0 NOT NULL,
    map_id uuid NOT NULL,
    revealed boolean DEFAULT true NOT NULL,
    character_id uuid NOT NULL,
    rotation double precision DEFAULT 0 NOT NULL,
    acted boolean DEFAULT false NOT NULL,
    light text,
    dark_sight integer DEFAULT 0 NOT NULL,
    size double precision DEFAULT 1 NOT NULL,
    elevation integer DEFAULT 0 NOT NULL
);

CREATE TABLE token_state (
    token_id uuid NOT NULL,
    state_id uuid NOT NULL,
    turns_left integer,
    sort_order integer NOT NULL,
    turn_of uuid
);

CREATE TABLE token_weapon (
    token_id uuid NOT NULL,
    sort_order integer NOT NULL,
    name character varying(40) NOT NULL,
    stats text NOT NULL
);

CREATE TABLE token_wound (
    token_id uuid NOT NULL,
    sort_order integer NOT NULL,
    name character varying(40) NOT NULL,
    current_hp integer NOT NULL,
    max_hp integer NOT NULL
);

CREATE TABLE travel_map (
    map_id uuid NOT NULL,
    columns integer NOT NULL,
    rows integer NOT NULL,
    terrain bytea NOT NULL,
    vegetation bytea NOT NULL,
    altitude bytea NOT NULL,
    lines bytea NOT NULL,
    explored bytea NOT NULL,
    picture_id uuid,
    picture_scale double precision,
    picture_offset_x integer,
    picture_offset_y integer,
    painted bytea NOT NULL,
    side_roads bytea NOT NULL
);

CREATE TABLE travel_party (
    map_id uuid NOT NULL,
    id uuid NOT NULL,
    sort_order integer NOT NULL,
    kind character varying(10) NOT NULL,
    hex integer,
    name character varying(60) NOT NULL,
    image_id uuid,
    hidden boolean NOT NULL,
    behind bigint NOT NULL
);

CREATE TABLE travel_party_member (
    map_id uuid NOT NULL,
    party_id uuid NOT NULL,
    character_id uuid NOT NULL,
    sort_order integer NOT NULL
);

CREATE TABLE travel_site (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    map_id uuid NOT NULL,
    hex integer NOT NULL,
    type character varying(20) NOT NULL,
    name character varying(100) NOT NULL,
    player_text text NOT NULL,
    gm_text text NOT NULL,
    hidden boolean NOT NULL,
    local_map_id uuid,
    created_at timestamp with time zone NOT NULL,
    place integer NOT NULL
);

CREATE TABLE user_identity (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    provider character varying(16) NOT NULL,
    subject character varying(255) NOT NULL,
    email character varying(320),
    email_verified boolean DEFAULT false NOT NULL,
    name character varying(255),
    created_at timestamp with time zone NOT NULL
);

CREATE TABLE wall (
    id uuid NOT NULL,
    session_id uuid NOT NULL,
    x1 double precision NOT NULL,
    y1 double precision NOT NULL,
    x2 double precision NOT NULL,
    y2 double precision NOT NULL,
    kind character varying(20) NOT NULL,
    door_open boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone NOT NULL,
    revealed boolean DEFAULT false NOT NULL,
    map_id uuid NOT NULL,
    color character varying(9),
    object_id uuid,
    thickness character varying(10) DEFAULT 'THIN'::character varying NOT NULL,
    cap character varying(10) DEFAULT 'ROUND'::character varying NOT NULL,
    bends text,
    curve_id uuid
);

ALTER TABLE ONLY fight_log_line ALTER COLUMN seq SET DEFAULT nextval('fight_log_line_seq_seq'::regclass);

ALTER TABLE ONLY app_user
    ADD CONSTRAINT app_user_pkey PRIMARY KEY (id);

ALTER TABLE ONLY background_design
    ADD CONSTRAINT background_design_pkey PRIMARY KEY (map_id);

ALTER TABLE ONLY backup_state
    ADD CONSTRAINT backup_state_pkey PRIMARY KEY (id);

ALTER TABLE ONLY calendar_feed
    ADD CONSTRAINT calendar_feed_pkey PRIMARY KEY (id);

ALTER TABLE ONLY calendar_feed
    ADD CONSTRAINT calendar_feed_token_key UNIQUE (token);

ALTER TABLE ONLY campaign_creature
    ADD CONSTRAINT campaign_creature_pkey PRIMARY KEY (id);

ALTER TABLE ONLY campaign_gear
    ADD CONSTRAINT campaign_gear_pkey PRIMARY KEY (id);

ALTER TABLE ONLY campaign_save
    ADD CONSTRAINT campaign_save_pkey PRIMARY KEY (session_id);

ALTER TABLE ONLY campaign_skill
    ADD CONSTRAINT campaign_skill_pkey PRIMARY KEY (id);

ALTER TABLE ONLY campaign_stat
    ADD CONSTRAINT campaign_stat_pkey PRIMARY KEY (id);

ALTER TABLE ONLY campaign_state
    ADD CONSTRAINT campaign_state_pkey PRIMARY KEY (id);

ALTER TABLE ONLY character_location_hp
    ADD CONSTRAINT character_location_hp_pkey PRIMARY KEY (character_id, location_id);

ALTER TABLE ONLY character_sheet
    ADD CONSTRAINT character_sheet_pkey PRIMARY KEY (character_id);

ALTER TABLE ONLY character_stat
    ADD CONSTRAINT character_stat_pkey PRIMARY KEY (character_id, stat_id);

ALTER TABLE ONLY clock
    ADD CONSTRAINT clock_pkey PRIMARY KEY (id);

ALTER TABLE ONLY dice_roll
    ADD CONSTRAINT dice_roll_pkey PRIMARY KEY (id);

ALTER TABLE ONLY discord_link
    ADD CONSTRAINT discord_link_pkey PRIMARY KEY (session_id);

ALTER TABLE ONLY fight_log_line
    ADD CONSTRAINT fight_log_line_pkey PRIMARY KEY (seq);

ALTER TABLE ONLY fight
    ADD CONSTRAINT fight_pkey PRIMARY KEY (id);

ALTER TABLE ONLY fog_state
    ADD CONSTRAINT fog_state_pkey PRIMARY KEY (map_id);

ALTER TABLE ONLY game_map
    ADD CONSTRAINT game_map_pkey PRIMARY KEY (id);

ALTER TABLE ONLY game_session
    ADD CONSTRAINT game_session_join_code_key UNIQUE (join_code);

ALTER TABLE ONLY game_session
    ADD CONSTRAINT game_session_pkey PRIMARY KEY (id);

ALTER TABLE ONLY generator_form
    ADD CONSTRAINT generator_form_name_unique UNIQUE (project_id, name);

ALTER TABLE ONLY generator_form
    ADD CONSTRAINT generator_form_pkey PRIMARY KEY (id);

ALTER TABLE ONLY generator_project
    ADD CONSTRAINT generator_project_name_unique UNIQUE (owner, name);

ALTER TABLE ONLY generator_project
    ADD CONSTRAINT generator_project_pkey PRIMARY KEY (id);

ALTER TABLE ONLY generator_table
    ADD CONSTRAINT generator_table_name_unique UNIQUE (project_id, name);

ALTER TABLE ONLY generator_table
    ADD CONSTRAINT generator_table_pkey PRIMARY KEY (id);

ALTER TABLE ONLY handout
    ADD CONSTRAINT handout_pkey PRIMARY KEY (id);

ALTER TABLE ONLY handout_player
    ADD CONSTRAINT handout_player_pkey PRIMARY KEY (handout_id, participant_id);

ALTER TABLE ONLY hit_location
    ADD CONSTRAINT hit_location_number_unique UNIQUE (table_id, location_number);

ALTER TABLE ONLY hit_location
    ADD CONSTRAINT hit_location_pkey PRIMARY KEY (id);

ALTER TABLE ONLY hit_location_table
    ADD CONSTRAINT hit_location_table_pkey PRIMARY KEY (id);

ALTER TABLE ONLY home_notice
    ADD CONSTRAINT home_notice_pkey PRIMARY KEY (id);

ALTER TABLE ONLY image_data
    ADD CONSTRAINT image_data_content_unique UNIQUE (session_id, sha256);

ALTER TABLE ONLY image_data
    ADD CONSTRAINT image_data_pkey PRIMARY KEY (id);

ALTER TABLE ONLY image
    ADD CONSTRAINT image_pkey PRIMARY KEY (id);

ALTER TABLE ONLY library_image_label
    ADD CONSTRAINT library_image_label_pkey PRIMARY KEY (image_id, label_id);

ALTER TABLE ONLY library_image
    ADD CONSTRAINT library_image_pkey PRIMARY KEY (id);

ALTER TABLE ONLY library_label
    ADD CONSTRAINT library_label_pkey PRIMARY KEY (id);

ALTER TABLE ONLY map_floor
    ADD CONSTRAINT map_floor_pkey PRIMARY KEY (id);

ALTER TABLE ONLY map_object
    ADD CONSTRAINT map_object_pkey PRIMARY KEY (id);

ALTER TABLE ONLY note
    ADD CONSTRAINT note_pkey PRIMARY KEY (id);

ALTER TABLE ONLY participant
    ADD CONSTRAINT participant_pkey PRIMARY KEY (id);

ALTER TABLE ONLY planned_session_absent
    ADD CONSTRAINT planned_session_absent_pkey PRIMARY KEY (planned_session_id, participant_id);

ALTER TABLE ONLY planned_session
    ADD CONSTRAINT planned_session_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sample_picture_label
    ADD CONSTRAINT sample_picture_label_pkey PRIMARY KEY (sample_key, label_id);

ALTER TABLE ONLY server_limits
    ADD CONSTRAINT server_limits_pkey PRIMARY KEY (id);

ALTER TABLE ONLY spring_session_attributes
    ADD CONSTRAINT spring_session_attributes_pk PRIMARY KEY (session_primary_id, attribute_name);

ALTER TABLE ONLY spring_session
    ADD CONSTRAINT spring_session_pk PRIMARY KEY (primary_id);

ALTER TABLE ONLY stroke
    ADD CONSTRAINT stroke_pkey PRIMARY KEY (id);

ALTER TABLE ONLY token
    ADD CONSTRAINT token_pkey PRIMARY KEY (id);

ALTER TABLE ONLY token_state
    ADD CONSTRAINT token_state_pkey PRIMARY KEY (token_id, state_id);

ALTER TABLE ONLY token_weapon
    ADD CONSTRAINT token_weapon_pkey PRIMARY KEY (token_id, sort_order);

ALTER TABLE ONLY token_wound
    ADD CONSTRAINT token_wound_pkey PRIMARY KEY (token_id, sort_order);

ALTER TABLE ONLY travel_map
    ADD CONSTRAINT travel_map_pkey PRIMARY KEY (map_id);

ALTER TABLE ONLY travel_party_member
    ADD CONSTRAINT travel_party_member_pkey PRIMARY KEY (map_id, character_id);

ALTER TABLE ONLY travel_party
    ADD CONSTRAINT travel_party_pkey PRIMARY KEY (map_id, id);

ALTER TABLE ONLY travel_site
    ADD CONSTRAINT travel_site_pkey PRIMARY KEY (id);

ALTER TABLE ONLY user_identity
    ADD CONSTRAINT user_identity_pkey PRIMARY KEY (id);

ALTER TABLE ONLY user_identity
    ADD CONSTRAINT user_identity_provider_subject_key UNIQUE (provider, subject);

ALTER TABLE ONLY wall
    ADD CONSTRAINT wall_pkey PRIMARY KEY (id);

CREATE UNIQUE INDEX app_user_display_name_key ON app_user USING btree (display_name_key);

CREATE UNIQUE INDEX calendar_feed_participant ON calendar_feed USING btree (participant_id) WHERE ((replaced_at IS NULL) AND (participant_id IS NOT NULL));

CREATE INDEX calendar_feed_participant_made ON calendar_feed USING btree (participant_id, created_at) WHERE (participant_id IS NOT NULL);

CREATE INDEX calendar_feed_replaced ON calendar_feed USING btree (replaced_at) WHERE (replaced_at IS NOT NULL);

CREATE UNIQUE INDEX calendar_feed_user ON calendar_feed USING btree (user_id) WHERE ((replaced_at IS NULL) AND (user_id IS NOT NULL));

CREATE INDEX calendar_feed_user_made ON calendar_feed USING btree (user_id, created_at) WHERE (user_id IS NOT NULL);

CREATE INDEX campaign_creature_session_idx ON campaign_creature USING btree (session_id);

CREATE INDEX campaign_gear_session ON campaign_gear USING btree (session_id);

CREATE INDEX campaign_skill_session ON campaign_skill USING btree (session_id);

CREATE INDEX campaign_stat_session ON campaign_stat USING btree (session_id);

CREATE INDEX campaign_state_session ON campaign_state USING btree (session_id);

CREATE INDEX character_location_hp_location_idx ON character_location_hp USING btree (location_id);

CREATE INDEX character_sheet_hit_location_table_idx ON character_sheet USING btree (hit_location_table_id);

CREATE INDEX character_sheet_session ON character_sheet USING btree (session_id);

CREATE INDEX character_stat_stat_idx ON character_stat USING btree (stat_id);

CREATE INDEX clock_session_idx ON clock USING btree (session_id);

CREATE INDEX dice_roll_at ON dice_roll USING btree (at);

CREATE INDEX dice_roll_campaign ON dice_roll USING btree (session_id, at);

CREATE INDEX fight_campaign ON fight USING btree (session_id, started_at);

CREATE INDEX fight_log_line_fight ON fight_log_line USING btree (fight_id, seq);

CREATE INDEX fight_map ON fight USING btree (map_id);

CREATE INDEX fight_started ON fight USING btree (started_at);

CREATE INDEX game_map_session_idx ON game_map USING btree (session_id, sort_order);

CREATE INDEX game_session_offered_to ON game_session USING btree (offered_to_user_id) WHERE (offered_to_user_id IS NOT NULL);

CREATE INDEX game_session_owner_user_idx ON game_session USING btree (owner_user_id);

CREATE INDEX game_session_trashed ON game_session USING btree (trashed_at) WHERE (trashed_at IS NOT NULL);

CREATE INDEX generator_project_public ON generator_project USING btree (is_public);

CREATE INDEX handout_player_participant_idx ON handout_player USING btree (participant_id);

CREATE INDEX handout_session_idx ON handout USING btree (session_id);

CREATE INDEX hit_location_session ON hit_location USING btree (session_id);

CREATE INDEX hit_location_table_session ON hit_location_table USING btree (session_id);

CREATE UNIQUE INDEX image_builtin_idx ON image USING btree (session_id, builtin) WHERE (builtin IS NOT NULL);

CREATE INDEX image_data_idx ON image USING btree (data_id);

CREATE INDEX image_library_copy ON image USING btree (session_id, library_image_id);

CREATE INDEX image_library_image_idx ON image USING btree (library_image_id);

CREATE INDEX library_image_created ON library_image USING btree (created_at DESC);

CREATE INDEX library_image_label_label ON library_image_label USING btree (label_id);

CREATE INDEX library_image_sha256 ON library_image USING btree (sha256);

CREATE INDEX library_image_trashed ON library_image USING btree (trashed_at) WHERE (trashed_at IS NOT NULL);

CREATE INDEX library_image_uploaded_by_idx ON library_image USING btree (uploaded_by);

CREATE UNIQUE INDEX library_label_name ON library_label USING btree (lower((name)::text));

CREATE INDEX map_floor_map_idx ON map_floor USING btree (map_id);

CREATE INDEX map_floor_session_idx ON map_floor USING btree (session_id);

CREATE INDEX map_object_map_idx ON map_object USING btree (map_id);

CREATE INDEX map_object_session_idx ON map_object USING btree (session_id);

CREATE INDEX note_map_idx ON note USING btree (map_id);

CREATE INDEX note_session_idx ON note USING btree (session_id);

CREATE UNIQUE INDEX participant_rejoin_key_hash_idx ON participant USING btree (rejoin_key_hash);

CREATE INDEX participant_session_idx ON participant USING btree (session_id);

CREATE UNIQUE INDEX participant_session_user ON participant USING btree (session_id, user_id) WHERE (user_id IS NOT NULL);

CREATE INDEX participant_user ON participant USING btree (user_id) WHERE (user_id IS NOT NULL);

CREATE INDEX planned_session_absent_participant ON planned_session_absent USING btree (participant_id);

CREATE INDEX planned_session_campaign ON planned_session USING btree (session_id, starts_at);

CREATE INDEX planned_session_start ON planned_session USING btree (starts_at);

CREATE INDEX sample_picture_label_label ON sample_picture_label USING btree (label_id);

CREATE UNIQUE INDEX spring_session_ix1 ON spring_session USING btree (session_id);

CREATE INDEX spring_session_ix2 ON spring_session USING btree (expiry_time);

CREATE INDEX spring_session_ix3 ON spring_session USING btree (principal_name);

CREATE INDEX stroke_map_idx ON stroke USING btree (map_id, created_at);

CREATE INDEX stroke_session_idx ON stroke USING btree (session_id, created_at);

CREATE INDEX token_character_idx ON token USING btree (character_id);

CREATE INDEX token_map_idx ON token USING btree (map_id);

CREATE INDEX token_owner_participant_idx ON token USING btree (owner_participant_id);

CREATE INDEX token_session_idx ON token USING btree (session_id);

CREATE INDEX token_state_state_idx ON token_state USING btree (state_id);

CREATE INDEX travel_site_local_map_idx ON travel_site USING btree (local_map_id);

CREATE INDEX travel_site_map_idx ON travel_site USING btree (map_id);

CREATE INDEX travel_site_session_idx ON travel_site USING btree (session_id);

CREATE INDEX user_identity_email ON user_identity USING btree (email) WHERE email_verified;

CREATE INDEX user_identity_user ON user_identity USING btree (user_id);

CREATE INDEX wall_map_idx ON wall USING btree (map_id);

CREATE INDEX wall_object_idx ON wall USING btree (object_id);

CREATE INDEX wall_session_idx ON wall USING btree (session_id);

ALTER TABLE ONLY background_design
    ADD CONSTRAINT background_design_map_id_fkey FOREIGN KEY (map_id) REFERENCES game_map(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY calendar_feed
    ADD CONSTRAINT calendar_feed_user_id_fkey FOREIGN KEY (user_id) REFERENCES app_user(id) ON DELETE CASCADE;

ALTER TABLE ONLY campaign_creature
    ADD CONSTRAINT campaign_creature_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY campaign_gear
    ADD CONSTRAINT campaign_gear_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY campaign_save
    ADD CONSTRAINT campaign_save_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY campaign_skill
    ADD CONSTRAINT campaign_skill_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY campaign_stat
    ADD CONSTRAINT campaign_stat_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY campaign_state
    ADD CONSTRAINT campaign_state_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY character_location_hp
    ADD CONSTRAINT character_location_hp_character_id_fkey FOREIGN KEY (character_id) REFERENCES character_sheet(character_id) ON DELETE CASCADE;

ALTER TABLE ONLY character_location_hp
    ADD CONSTRAINT character_location_hp_location_id_fkey FOREIGN KEY (location_id) REFERENCES hit_location(id) ON DELETE CASCADE;

ALTER TABLE ONLY character_sheet
    ADD CONSTRAINT character_sheet_hit_location_table_id_fkey FOREIGN KEY (hit_location_table_id) REFERENCES hit_location_table(id) ON DELETE SET NULL;

ALTER TABLE ONLY character_sheet
    ADD CONSTRAINT character_sheet_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY character_stat
    ADD CONSTRAINT character_stat_character_id_fkey FOREIGN KEY (character_id) REFERENCES character_sheet(character_id) ON DELETE CASCADE;

ALTER TABLE ONLY character_stat
    ADD CONSTRAINT character_stat_stat_id_fkey FOREIGN KEY (stat_id) REFERENCES campaign_stat(id) ON DELETE CASCADE;

ALTER TABLE ONLY clock
    ADD CONSTRAINT clock_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY dice_roll
    ADD CONSTRAINT dice_roll_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY discord_link
    ADD CONSTRAINT discord_link_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY fight_log_line
    ADD CONSTRAINT fight_log_line_fight_id_fkey FOREIGN KEY (fight_id) REFERENCES fight(id) ON DELETE CASCADE;

ALTER TABLE ONLY fight
    ADD CONSTRAINT fight_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY fog_state
    ADD CONSTRAINT fog_state_map_id_fkey FOREIGN KEY (map_id) REFERENCES game_map(id) ON DELETE CASCADE;

ALTER TABLE ONLY game_map
    ADD CONSTRAINT game_map_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY game_session
    ADD CONSTRAINT game_session_offered_to_user_id_fkey FOREIGN KEY (offered_to_user_id) REFERENCES app_user(id) ON DELETE SET NULL;

ALTER TABLE ONLY game_session
    ADD CONSTRAINT game_session_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES app_user(id) ON DELETE SET NULL;

ALTER TABLE ONLY generator_form
    ADD CONSTRAINT generator_form_project_id_fkey FOREIGN KEY (project_id) REFERENCES generator_project(id) ON DELETE CASCADE;

ALTER TABLE ONLY generator_table
    ADD CONSTRAINT generator_table_project_id_fkey FOREIGN KEY (project_id) REFERENCES generator_project(id) ON DELETE CASCADE;

ALTER TABLE ONLY handout_player
    ADD CONSTRAINT handout_player_handout_id_fkey FOREIGN KEY (handout_id) REFERENCES handout(id) ON DELETE CASCADE;

ALTER TABLE ONLY handout_player
    ADD CONSTRAINT handout_player_participant_id_fkey FOREIGN KEY (participant_id) REFERENCES participant(id) ON DELETE CASCADE;

ALTER TABLE ONLY handout
    ADD CONSTRAINT handout_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY hit_location
    ADD CONSTRAINT hit_location_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY hit_location
    ADD CONSTRAINT hit_location_table_id_fkey FOREIGN KEY (table_id) REFERENCES hit_location_table(id) ON DELETE CASCADE;

ALTER TABLE ONLY hit_location_table
    ADD CONSTRAINT hit_location_table_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY image
    ADD CONSTRAINT image_data_fk FOREIGN KEY (data_id) REFERENCES image_data(id);

ALTER TABLE ONLY image
    ADD CONSTRAINT image_library_image_id_fkey FOREIGN KEY (library_image_id) REFERENCES library_image(id) ON DELETE SET NULL;

ALTER TABLE ONLY library_image_label
    ADD CONSTRAINT library_image_label_image_id_fkey FOREIGN KEY (image_id) REFERENCES library_image(id) ON DELETE CASCADE;

ALTER TABLE ONLY library_image_label
    ADD CONSTRAINT library_image_label_label_id_fkey FOREIGN KEY (label_id) REFERENCES library_label(id) ON DELETE CASCADE;

ALTER TABLE ONLY library_image
    ADD CONSTRAINT library_image_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES app_user(id) ON DELETE SET NULL;

ALTER TABLE ONLY map_floor
    ADD CONSTRAINT map_floor_map_id_fkey FOREIGN KEY (map_id) REFERENCES game_map(id) ON DELETE CASCADE;

ALTER TABLE ONLY map_floor
    ADD CONSTRAINT map_floor_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY map_object
    ADD CONSTRAINT map_object_map_id_fkey FOREIGN KEY (map_id) REFERENCES game_map(id) ON DELETE CASCADE;

ALTER TABLE ONLY map_object
    ADD CONSTRAINT map_object_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY note
    ADD CONSTRAINT note_map_id_fkey FOREIGN KEY (map_id) REFERENCES game_map(id) ON DELETE CASCADE;

ALTER TABLE ONLY note
    ADD CONSTRAINT note_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY participant
    ADD CONSTRAINT participant_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY participant
    ADD CONSTRAINT participant_user_id_fkey FOREIGN KEY (user_id) REFERENCES app_user(id) ON DELETE SET NULL;

ALTER TABLE ONLY planned_session_absent
    ADD CONSTRAINT planned_session_absent_participant_id_fkey FOREIGN KEY (participant_id) REFERENCES participant(id) ON DELETE CASCADE;

ALTER TABLE ONLY planned_session_absent
    ADD CONSTRAINT planned_session_absent_planned_session_id_fkey FOREIGN KEY (planned_session_id) REFERENCES planned_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY planned_session
    ADD CONSTRAINT planned_session_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY sample_picture_label
    ADD CONSTRAINT sample_picture_label_label_id_fkey FOREIGN KEY (label_id) REFERENCES library_label(id) ON DELETE CASCADE;

ALTER TABLE ONLY spring_session_attributes
    ADD CONSTRAINT spring_session_attributes_fk FOREIGN KEY (session_primary_id) REFERENCES spring_session(primary_id) ON DELETE CASCADE;

ALTER TABLE ONLY stroke
    ADD CONSTRAINT stroke_map_id_fkey FOREIGN KEY (map_id) REFERENCES game_map(id) ON DELETE CASCADE;

ALTER TABLE ONLY stroke
    ADD CONSTRAINT stroke_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY token
    ADD CONSTRAINT token_map_id_fkey FOREIGN KEY (map_id) REFERENCES game_map(id) ON DELETE CASCADE;

ALTER TABLE ONLY token
    ADD CONSTRAINT token_owner_participant_id_fkey FOREIGN KEY (owner_participant_id) REFERENCES participant(id) ON DELETE SET NULL;

ALTER TABLE ONLY token
    ADD CONSTRAINT token_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY token_state
    ADD CONSTRAINT token_state_state_id_fkey FOREIGN KEY (state_id) REFERENCES campaign_state(id) ON DELETE CASCADE;

ALTER TABLE ONLY token_state
    ADD CONSTRAINT token_state_token_id_fkey FOREIGN KEY (token_id) REFERENCES token(id) ON DELETE CASCADE;

ALTER TABLE ONLY token_weapon
    ADD CONSTRAINT token_weapon_token_id_fkey FOREIGN KEY (token_id) REFERENCES token(id) ON DELETE CASCADE;

ALTER TABLE ONLY token_wound
    ADD CONSTRAINT token_wound_token_id_fkey FOREIGN KEY (token_id) REFERENCES token(id) ON DELETE CASCADE;

ALTER TABLE ONLY travel_map
    ADD CONSTRAINT travel_map_map_id_fkey FOREIGN KEY (map_id) REFERENCES game_map(id) ON DELETE CASCADE;

ALTER TABLE ONLY travel_party
    ADD CONSTRAINT travel_party_map_id_fkey FOREIGN KEY (map_id) REFERENCES travel_map(map_id) ON DELETE CASCADE;

ALTER TABLE ONLY travel_party_member
    ADD CONSTRAINT travel_party_member_map_id_fkey FOREIGN KEY (map_id) REFERENCES travel_map(map_id) ON DELETE CASCADE;

ALTER TABLE ONLY travel_site
    ADD CONSTRAINT travel_site_local_map_id_fkey FOREIGN KEY (local_map_id) REFERENCES game_map(id) ON DELETE SET NULL;

ALTER TABLE ONLY travel_site
    ADD CONSTRAINT travel_site_map_id_fkey FOREIGN KEY (map_id) REFERENCES game_map(id) ON DELETE CASCADE;

ALTER TABLE ONLY travel_site
    ADD CONSTRAINT travel_site_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

ALTER TABLE ONLY user_identity
    ADD CONSTRAINT user_identity_user_id_fkey FOREIGN KEY (user_id) REFERENCES app_user(id) ON DELETE CASCADE;

ALTER TABLE ONLY wall
    ADD CONSTRAINT wall_map_id_fkey FOREIGN KEY (map_id) REFERENCES game_map(id) ON DELETE CASCADE;

ALTER TABLE ONLY wall
    ADD CONSTRAINT wall_session_id_fkey FOREIGN KEY (session_id) REFERENCES game_session(id) ON DELETE CASCADE;

-- The tables that always have one row.
INSERT INTO backup_state (id) VALUES (1);
INSERT INTO server_limits (id) VALUES (1);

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
