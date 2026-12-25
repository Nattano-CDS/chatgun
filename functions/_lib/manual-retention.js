import {previewRetentionCleanup,runRetentionCleanup} from './retention.js';
import {cleanupAdminAccessSessions} from './cloudflare-admin-session.js';
import {drainMediaDeletionQueue} from './media-cleanup.js';

export const MANUAL_PRIVACY_BATCH=50;
export const MANUAL_MEDIA_BATCH=4;
export const MANUAL_CONFIRMATION='DELETE EXPIRED';

export function manualRetentionEnabled(env){
  return env.DEPLOYMENT_ENVIRONMENT==='production' && env.MANUAL_RETENTION_ENABLED==='true' && env.ADMIN_CLOUDFLARE_ACCESS_REQUIRED==='true';
}

async function checkIntegrity(db){
  if(await db.prepare('PRAGMA foreign_key_check').first())throw new Error('manual_cleanup_integrity_error');
}
async function mediaCandidates(db,cutoff){
  const rows=await db.prepare(`SELECT object_key FROM media_deletion_queue q
    WHERE q.completed_at IS NULL AND q.next_attempt_at<=? AND q.attempts<10
    AND (q.processing_nonce IS NULL OR q.lease_until<=?)
    AND NOT EXISTS(SELECT 1 FROM social_media m WHERE m.object_key=q.object_key AND m.state<>'pending_deletion')
    ORDER BY q.created_at,q.object_key LIMIT ?`).bind(cutoff,cutoff,MANUAL_MEDIA_BATCH).all();
  return (rows.results||[]).map(row=>row.object_key);
}
async function privacyPreview(db,cutoff){
  const counts=await previewRetentionCleanup(db,cutoff,MANUAL_PRIVACY_BATCH);
  const admin=await db.prepare(`SELECT COUNT(*) count FROM (
    SELECT token_hash FROM cloudflare_admin_sessions WHERE assertion_expires_at<=? LIMIT ?)`).bind(cutoff,MANUAL_PRIVACY_BATCH).first();
  counts.expiredAdminSessions=Number(admin?.count||0);
  return counts;
}
function total(counts){return Object.values(counts).reduce((a,b)=>a+Number(b||0),0);}
export async function manualRetentionPreview(env,cutoff){
  if(!manualRetentionEnabled(env))throw new Error('manual_cleanup_disabled');
  await checkIntegrity(env.DB);
  const privacy=await privacyPreview(env.DB,cutoff),media=await mediaCandidates(env.DB,cutoff);
  const backlog=await env.DB.prepare(`SELECT COUNT(*) pending,SUM(CASE WHEN attempts>=10 THEN 1 ELSE 0 END) exhausted FROM media_deletion_queue WHERE completed_at IS NULL`).first();
  return {cutoff,privacy,privacyCount:total(privacy),mediaCount:media.length,pending:Number(backlog?.pending||0),exhausted:Number(backlog?.exhausted||0),privacyBatch:MANUAL_PRIVACY_BATCH,mediaBatch:MANUAL_MEDIA_BATCH};
}
export async function executeManualRetention(env,{kind,cutoff,expectedCount,confirmation},now){
  if(!manualRetentionEnabled(env))throw new Error('manual_cleanup_disabled');
  if(!['privacy','media'].includes(kind)||confirmation!==MANUAL_CONFIRMATION||!Number.isSafeInteger(cutoff)||cutoff>now||cutoff<now-300||!Number.isSafeInteger(expectedCount)||expectedCount<1)throw new Error('manual_cleanup_invalid_confirmation');
  await checkIntegrity(env.DB);
  if(kind==='privacy'){
    const preview=await privacyPreview(env.DB,cutoff);
    if(total(preview)!==expectedCount)throw new Error('manual_cleanup_preview_changed');
    const deleted=await runRetentionCleanup(env.DB,cutoff,MANUAL_PRIVACY_BATCH);
    deleted.expiredAdminSessions=await cleanupAdminAccessSessions(env.DB,cutoff,MANUAL_PRIVACY_BATCH);
    return {kind,affected:total(deleted),counts:deleted};
  }
  const keys=await mediaCandidates(env.DB,cutoff);
  if(keys.length!==expectedCount)throw new Error('manual_cleanup_preview_changed');
  if(!env.MEDIA)throw new Error('manual_cleanup_media_binding_missing');
  // Explicit scoped invocation after owner confirmation; the established worker
  // helper still claims each queued object atomically and excludes active media.
  const result=await drainMediaDeletionQueue({...env,MEDIA_CLEANUP_ENABLED:'true'},now,{objectKeys:keys});
  return {kind,affected:result.completed,failed:result.failed,exhausted:result.exhausted};
}
