import privacy from './privacy-cleanup.js';
import media from './media-cleanup.js';

export const PUBLIC_CLEANUP_CRON = '*/15 12-14 * * *';

// One Free-plan Cron Trigger, one kind of deletion per invocation. No
// HTTP administration, no emails/webhooks, no cross-environment execution.
export function scheduledCleanupKind(controller) {
  if (controller?.cron !== PUBLIC_CLEANUP_CRON || !Number.isFinite(controller.scheduledTime)) return null;
  const t = new Date(controller.scheduledTime);
  const h = t.getUTCHours(), m = t.getUTCMinutes();
  if (h < 12 || h > 14 || m % 15 !== 0) return null;
  return h === 12 && m === 15 ? 'privacy' : 'media';
}

export async function checkProductionBindings(env) {
  if (!env.DB || !env.MEDIA) throw new Error('cleanup_bindings_missing');
  const schema = await env.DB.prepare(`SELECT
    (SELECT COUNT(*) FROM pragma_foreign_key_check) AS violations,
    (SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN (
      'eligibility_review_requests','administration_access_events','account_safety_notifications',
      'oauth_flows','beta_invitations','sessions','rate_limits','otp_challenges',
      'session_auth_evidence','account_deletion_requests','deletion_receipts',
      'member_profiles','member_presence_leases','age_assurance_events',
      'media_deletion_queue','social_media','social_messages')) AS tables_present,
    (SELECT COUNT(*) FROM media_deletion_queue WHERE completed_at IS NULL) AS pending,
    (SELECT COUNT(*) FROM media_deletion_queue WHERE completed_at IS NULL AND attempts>=10) AS exhausted`).first();
  if (Number(schema?.violations) !== 0 || Number(schema?.tables_present) !== 17)
    throw new Error('cleanup_schema_check_failed');
  // Read-only R2 capability check; never log keys or content.
  await env.MEDIA.list({limit:1});
  return {violations:0,tablesPresent:17,pending:Number(schema.pending),exhausted:Number(schema.exhausted)};
}

export async function dispatchProductionCleanup(controller, env, context, jobs={privacy,media}) {
  const kind = scheduledCleanupKind(controller);
  if (env.DEPLOYMENT_ENVIRONMENT !== 'production' || !kind) return;
  if (env.PUBLIC_CLEANUP_PREFLIGHT_ENABLED === 'true') {
    if (env.RETENTION_CLEANUP_ENABLED !== 'false' || env.MEDIA_CLEANUP_ENABLED !== 'false')
      throw new Error('preflight_requires_both_deletion_flags_disabled');
    try {
      console.log(JSON.stringify({event:'public_cleanup_preflight_completed',...await checkProductionBindings(env)}));
    } catch {
      console.error(JSON.stringify({event:'public_cleanup_preflight_failed'}));
      throw new Error('public_cleanup_preflight_failed');
    }
    return;
  }
  // All three variables must match literally. A mixed/incomplete configuration
  // never deletes. Users can stop all deletes by setting either flag false.
  if (env.PUBLIC_CLEANUP_PREFLIGHT_ENABLED !== 'false' ||
      env.RETENTION_CLEANUP_ENABLED !== 'true' || env.MEDIA_CLEANUP_ENABLED !== 'true') {
    console.log(JSON.stringify({event:'public_cleanup_disabled'}));
    return;
  }
  // Capture the selected job's waitUntil and sanitize uncaught runtime errors
  // before they appear in logs. Never call both jobs within one invocation.
  const pending=[];
  try {
    await jobs[kind].scheduled(controller,env,{waitUntil(p){pending.push(Promise.resolve(p));}});
    await Promise.all(pending);
  } catch {
    console.error(JSON.stringify({event:'public_cleanup_failed',kind}));
    throw new Error('public_cleanup_failed_'+kind);
  }
}

export default {
  fetch(){return new Response('Not Found',{status:404,headers:{'cache-control':'no-store','content-type':'text/plain; charset=utf-8'}});},
  async scheduled(controller,env,context){context.waitUntil(dispatchProductionCleanup(controller,env,context));}
};
