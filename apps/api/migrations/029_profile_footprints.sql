CREATE TABLE profile_footprint_cities (
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 city_id text NOT NULL REFERENCES places(id) ON DELETE CASCADE,
 position smallint NOT NULL CHECK (position BETWEEN 1 AND 50),
 PRIMARY KEY (user_id,city_id),
 UNIQUE (user_id,position)
);
