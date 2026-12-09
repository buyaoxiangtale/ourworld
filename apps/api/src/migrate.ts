import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { importJournalTranslations } from './journal-translations.js';
import { pool } from './db.js';
import { CITY_COPY } from './city-copy.js';
import { COUNTRY_COPY,UPDATE_COUNTRY_COPY_SQL } from './country-copy.js';
import { fillDemoSignatures } from './demo-signatures.js';

export async function migrate():Promise<void> {
 const c=await pool.connect();
 try {
  await c.query('SELECT pg_advisory_lock(74821091)');
  await c.query('CREATE TABLE IF NOT EXISTS schema_migrations(version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='001'")).rowCount) {
   const sql=await readFile(new URL('../migrations/001_initial.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('001')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='002'")).rowCount) {
   const sql=await readFile(new URL('../migrations/002_profile_upgrade.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('002')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='003'")).rowCount) {
   const sql=await readFile(new URL('../migrations/003_profile_education.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('003')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='004'")).rowCount) {
   const sql=await readFile(new URL('../migrations/004_landmark_coordinates.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('004')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='005'")).rowCount) {
   const sql=await readFile(new URL('../migrations/005_city_copy.sql',import.meta.url),'utf8');
   const previousCopy=await readFile(new URL('../migrations/005_city_copy.json',import.meta.url),'utf8');
   await c.query('BEGIN');
   await c.query(sql,[previousCopy]);
   await c.query("INSERT INTO schema_migrations(version) VALUES('005')");
   await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='006'")).rowCount) {
   const sql=await readFile(new URL('../migrations/006_profile_bio_background.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('006')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='007'")).rowCount) {
   const sql=await readFile(new URL('../migrations/007_community_author_controls.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('007')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='008'")).rowCount) {
   const sql=await readFile(new URL('../migrations/008_group_conversations.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('008')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='009'")).rowCount) {
   const sql=await readFile(new URL('../migrations/009_comments_pagination.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('009')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='010'")).rowCount) {
   const sql=await readFile(new URL('../migrations/010_creation_requests.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('010')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='011'")).rowCount) {
   const sql=await readFile(new URL('../migrations/011_trip_revisions_and_report_decisions.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('011')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='012'")).rowCount) {
   const sql=await readFile(new URL('../migrations/012_verification_and_report_consistency.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('012')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='013'")).rowCount) {
   const sql=await readFile(new URL('../migrations/013_city_local_display_copy.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('013')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='014'")).rowCount) {
   const sql=await readFile(new URL('../migrations/014_content_translations.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await importJournalTranslations(c); await c.query("INSERT INTO schema_migrations(version) VALUES('014')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='015'")).rowCount) {
   const sql=await readFile(new URL('../migrations/015_city_journal_prose.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await importJournalTranslations(c); await c.query("INSERT INTO schema_migrations(version) VALUES('015')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='016'")).rowCount) {
   const sql=await readFile(new URL('../migrations/016_comment_likes.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('016')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='017'")).rowCount) {
   const sql=await readFile(new URL('../migrations/017_profile_signature_and_guide.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('017')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='018'")).rowCount) {
   const sql=await readFile(new URL('../migrations/018_conversation_list_preferences.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('018')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='019'")).rowCount) {
   await c.query('BEGIN');
   await c.query(UPDATE_COUNTRY_COPY_SQL,[JSON.stringify(COUNTRY_COPY)]);
   await c.query("INSERT INTO schema_migrations(version) VALUES('019')");
   await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='020'")).rowCount) {
   const sql=await readFile(new URL('../migrations/020_refresh_city_copy.sql',import.meta.url),'utf8');
   const previousCopy=await readFile(new URL('../migrations/005_city_copy.json',import.meta.url),'utf8');
   await c.query('BEGIN');
   await c.query(sql,[previousCopy,JSON.stringify(CITY_COPY)]);
   await c.query("INSERT INTO schema_migrations(version) VALUES('020')");
   await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='021'")).rowCount) {
   await c.query('BEGIN');
   await fillDemoSignatures(c);
   await c.query("INSERT INTO schema_migrations(version) VALUES('021')");
   await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='022'")).rowCount) {
   const sql=await readFile(new URL('../migrations/022_account_identities.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('022')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='023'")).rowCount) {
   const sql=await readFile(new URL('../migrations/023_profile_gender.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('023')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='024'")).rowCount) {
   const sql=await readFile(new URL('../migrations/024_profile_age.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('024')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='025'")).rowCount) {
   const sql=await readFile(new URL('../migrations/025_activity.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('025')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='026'")).rowCount) {
   const sql=await readFile(new URL('../migrations/026_friend_requests.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('026')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='027'")).rowCount) {
   const sql=await readFile(new URL('../migrations/027_retire_follow_and_mention.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('027')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='028'")).rowCount) {
   const sql=await readFile(new URL('../migrations/028_comment_replies.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('028')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='029'")).rowCount) {
   const sql=await readFile(new URL('../migrations/029_profile_footprints.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('029')"); await c.query('COMMIT');
  }
  if(!(await c.query("SELECT 1 FROM schema_migrations WHERE version='030'")).rowCount) {
   const sql=await readFile(new URL('../migrations/030_email_account_codes.sql',import.meta.url),'utf8');
   await c.query('BEGIN'); await c.query(sql); await c.query("INSERT INTO schema_migrations(version) VALUES('030')"); await c.query('COMMIT');
  }
 } catch(error) { await c.query('ROLLBACK').catch(()=>{}); throw error; }
 finally { await c.query('SELECT pg_advisory_unlock(74821091)').catch(()=>{}); c.release(); }
}
if(process.argv[1]===fileURLToPath(import.meta.url)) { migrate().then(()=>{console.log('Database migrated');return pool.end();}).catch(error=>{console.error(error);process.exitCode=1;return pool.end();}); }
