-- Existing age values are editable claims and cannot establish a birth date.
ALTER TABLE users
 ADD COLUMN birth_date date,
 ADD COLUMN show_age boolean NOT NULL DEFAULT false,
 ADD CONSTRAINT show_age_requires_birth_date CHECK (NOT show_age OR birth_date IS NOT NULL);
