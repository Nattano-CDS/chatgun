import { drainMediaDeletionQueue, unixTime } from '../functions/_lib/media-cleanup.js';
export { drainMediaDeletionQueue } from '../functions/_lib/media-cleanup.js';

export default {
  async scheduled(_controller, env, context) {
    context.waitUntil((async () => {
      if (env.MEDIA_CLEANUP_ENABLED !== 'true') return;
      const now = unixTime();
      const result = await drainMediaDeletionQueue(env, now);
      console.log(JSON.stringify({ event: "media_cleanup", ...result }));
      if (env.DEPLOYMENT_ENVIRONMENT === 'production') {
        const overdue = await env.DB.prepare(`
          SELECT COUNT(*) count FROM media_deletion_queue
          WHERE completed_at IS NULL AND next_attempt_at <= ? AND created_at <= ?
        `).bind(now,now-86400).first();
        const counts = { failed:result.failed, exhausted:result.exhausted, overdue:Number(overdue?.count||0) };
        if (Object.values(counts).some(count=>count>0)) console.error(JSON.stringify({event:"media_cleanup_attention",...counts}));
      }
    })());
  },
};
