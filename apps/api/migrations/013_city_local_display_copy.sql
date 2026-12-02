UPDATE users
SET name = regexp_replace(name, ' · 演示 / Demo$', ''),
    bio = replace(
      regexp_replace(bio, '^演示账号，非真实用户。', '演示账号。'),
      E'\nFictional demo local in ', E'\nDemo account in '
    )
WHERE id ~ '^city-local-[a-f0-9]{32}-[1-5]$' AND email = id
  AND (name LIKE '% · 演示 / Demo' OR bio LIKE '演示账号，非真实用户。%'
       OR strpos(bio, E'\nFictional demo local in ') > 0);
