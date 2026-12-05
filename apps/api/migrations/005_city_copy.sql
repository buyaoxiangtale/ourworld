UPDATE places AS place
SET description = place.description || copy.value
FROM jsonb_each($1::jsonb) AS copy
WHERE place.id = copy.key AND place.kind = 'city'
  AND place.description IS DISTINCT FROM (place.description || copy.value);
