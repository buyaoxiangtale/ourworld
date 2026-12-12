import { z } from 'zod';
import { one, query, transaction, type Row } from './db.js';
import { mediaUrl } from './infrastructure.js';
import { assert, parse } from './security.js';

export async function latestVerification(actor: Row) {
  const row = await one(
    'SELECT * FROM verifications WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1',
    [actor.id],
  );
  return row ? (await verificationShapes([row]))[0] : null;
}

// Both the account history and the admin list can contain private legacy records.
export async function verificationShapes(rows: Row[]) {
  const fileIds = [...new Set(rows.flatMap(r => r.file_ids as string[]))];
  const files = fileIds.length ? await query<{ id: string; purpose: string }>('SELECT id,purpose FROM files WHERE id=ANY($1::text[])', [fileIds]) : [];
  const fileById = new Map(files.map(f => [f.id, { id: f.id, url: mediaUrl(f.id, f.purpose) }]));
  return rows.map(r => ({
    id: r.id, userId: r.user_id, kind: r.kind, name: r.name, description: r.description, fileIds: r.file_ids,
    files: [...new Set(r.file_ids as string[])].map(id => fileById.get(id)).filter(file => file !== undefined),
    ...(r.guide_documents ? { guideDocuments: r.guide_documents } : {}),
    status: r.status, reason: r.reason, createdAt: r.created_at.toISOString(),
  }));
}

export async function shareCredential(actor: Row, input: unknown) {
  const { kind, photoId } = parse(z.object({
    kind: z.enum(['agency', 'guide']), photoId: z.string().uuid(), sharePhoto: z.literal(true),
  }).strict(), input);
  const row = await transaction(async c => {
    const { rows: [account] } = await c.query('SELECT name,account_type FROM users WHERE id=$1 AND active FOR UPDATE', [actor.id]);
    assert(account, 401, 'UNAUTHORIZED', 'Account is unavailable');
    assert(account.account_type !== 'demo', 403, 'DEMO_CERTIFICATION_DISABLED', 'Demo accounts cannot receive certification');
    const photo = await c.query(`SELECT id FROM files WHERE id=$1 AND user_id=$2 AND purpose='credential'
    AND mime IN ('image/jpeg','image/png','image/webp')`, [photoId, actor.id]);
    assert(photo.rowCount, 400, 'INVALID_FILE', 'Choose your own credential photo');
    // Serialize with historical review decisions. No reviewer can override a later self-declaration.
    await c.query("UPDATE verifications SET status='rejected',reason='Superseded by a new credential',reviewed_at=now() WHERE user_id=$1 AND status='pending'", [actor.id]);
    const { rows: [saved] } = await c.query(`INSERT INTO verifications(user_id,kind,name,description,file_ids,status,created_at)
    VALUES($1,$2,$3,'',ARRAY[$4]::text[],'approved',clock_timestamp()) RETURNING *`, [actor.id, kind, account.name, photoId]);
    await c.query("UPDATE users SET account_type=$2,provider_status='approved',credential_photo_id=$3 WHERE id=$1", [actor.id, kind, photoId]);
    return saved;
  });
  return (await verificationShapes([row]))[0];
}
