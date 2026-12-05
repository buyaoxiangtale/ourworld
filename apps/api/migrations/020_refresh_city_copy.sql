WITH replacements AS (
    SELECT place.id, jsonb_object_agg(translation.key, translation.value) AS description
    FROM places AS place
    JOIN jsonb_each($2::jsonb) AS next ON place.id = next.key
    CROSS JOIN LATERAL jsonb_each(next.value) AS translation
    WHERE place.kind = 'city'
      AND (
          NULLIF(btrim(place.description ->> translation.key), '') IS NULL
          OR place.description -> translation.key = ($1::jsonb -> place.id) -> translation.key
      )
    GROUP BY place.id
)
UPDATE places AS place
SET description = place.description || replacements.description
FROM replacements
WHERE place.id = replacements.id
  AND place.description IS DISTINCT FROM (place.description || replacements.description);
