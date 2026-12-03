-- The city photo's author, source and license are listed in Photography credits.
UPDATE posts p
SET body = regexp_replace(p.body, '\n\n(Demo journal · City photograph|演示手记 · 城市摄影): [^\r\n]+(\r?\nderivative work: [^\r\n]+)?$', '')
FROM users u
WHERE p.user_id = u.id AND u.id ~ '^city-local-[0-9a-f]{32}-[1-5]$'
  AND p.id = 'city-journal-' || left(encode(sha256(convert_to(u.id, 'UTF8')), 'hex'), 32)
  AND p.body ~ '\n\n(Demo journal · City photograph|演示手记 · 城市摄影): ';
