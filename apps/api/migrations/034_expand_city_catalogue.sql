-- Migrations run before the development seed, so include missing parent countries.
-- Existing places may carry locally edited descriptions, covers and search aliases.
INSERT INTO places (id, kind, parent_id, country, name, lat, lng, description, image, aliases)
SELECT id, kind, "parentId", country, name, lat, lng, description, image, aliases
FROM jsonb_to_recordset($1::jsonb) AS incoming(
    id text, kind text, "parentId" text, country text, name jsonb,
    lat double precision, lng double precision, description jsonb, image text, aliases text[]
)
ON CONFLICT (id) DO NOTHING;
