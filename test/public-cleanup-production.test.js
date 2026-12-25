import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import worker,{PUBLIC_CLEANUP_CRON,scheduledCleanupKind,checkProductionBindings,dispatchProductionCleanup} from '../workers/public-cleanup-production.js';
import {TestD1} from './helpers/d1.js';

function controller(h,m,cron=PUBLIC_CLEANUP_CRON){return {cron,scheduledTime:Date.UTC(2026,11,25,h,m)};}
const active={DEPLOYMENT_ENVIRONMENT:'production',PUBLIC_CLEANUP_PREFLIGHT_ENABLED:'false',RETENTION_CLEANUP_ENABLED:'true',MEDIA_CLEANUP_ENABLED:'true'};
const disabled={...active,RETENTION_CLEANUP_ENABLED:'false',MEDIA_CLEANUP_ENABLED:'false'};

test('single cron dispatches privacy once and media 11 times in the owner monitoring window',async()=>{
 const kinds=[];
 const jobs={privacy:{async scheduled(c,e,ctx){ctx.waitUntil(Promise.resolve().then(()=>kinds.push('privacy')));}},media:{async scheduled(c,e,ctx){ctx.waitUntil(Promise.resolve().then(()=>kinds.push('media')));}}};
 for(let h=12;h<=14;h++)for(const m of [0,15,30,45])await dispatchProductionCleanup(controller(h,m),active,{},jobs);
 assert.equal(kinds.filter(x=>x==='privacy').length,1);
 assert.equal(kinds.filter(x=>x==='media').length,11);
 assert.equal(scheduledCleanupKind(controller(12,15)), 'privacy');
 assert.equal(scheduledCleanupKind(controller(15,0)),null);
 assert.equal(scheduledCleanupKind(controller(12,14)),null);
 assert.equal(scheduledCleanupKind(controller(12,15,'* * * * *')),null);
});

test('worker denies all HTTP and mixed or non-production activation cannot delete',async()=>{
 assert.equal(worker.fetch().status,404);
 const fail=()=>{throw new Error('must_not_run');};
 const jobs={privacy:{scheduled:fail},media:{scheduled:fail}};
 for(const env of [disabled,{...active,DEPLOYMENT_ENVIRONMENT:'staging'},{...active,RETENTION_CLEANUP_ENABLED:'false'},{...active,MEDIA_CLEANUP_ENABLED:'false'},{...active,PUBLIC_CLEANUP_PREFLIGHT_ENABLED:undefined}])
   await dispatchProductionCleanup(controller(12,15),env,{},jobs);
 await assert.rejects(dispatchProductionCleanup(controller(12,15),{...active,PUBLIC_CLEANUP_PREFLIGHT_ENABLED:'true'},{},jobs),/preflight_requires_both_deletion_flags_disabled/);
});

test('read-only preflight checks all required tables and R2 without deleting queued object',async()=>{
 const db=new TestD1({throughMigration:'0021_eligibility_review_requests.sql'});
 try{
  db.exec("INSERT INTO media_deletion_queue(object_key,operation_id,next_attempt_at,created_at) VALUES('private-key','op',1,1)");
  let checked=0;
  const env={...disabled,DB:db,MEDIA:{async list({limit}){assert.equal(limit,1);checked++;return {objects:[{key:'never-log'}]};},async delete(){throw Error('delete_not_allowed');}}};
  assert.deepEqual(await checkProductionBindings(env),{violations:0,tablesPresent:17,pending:1,exhausted:0});
  const fail=()=>{throw Error('must_not_run');};
  await dispatchProductionCleanup(controller(12,0),{...env,PUBLIC_CLEANUP_PREFLIGHT_ENABLED:'true'},{},{privacy:{scheduled:fail},media:{scheduled:fail}});
  assert.equal(checked,2);
  assert.equal((await db.prepare("SELECT COUNT(*) count FROM media_deletion_queue WHERE completed_at IS NULL").first()).count,1);
 }finally{db.close();}
});

test('disabled deployment only binds production stores, has no exposed routes or cron, uses internal logs',()=>{
 const c=JSON.parse(readFileSync(new URL('../wrangler.public-cleanup-production-disabled.jsonc',import.meta.url),'utf8'));
 assert.equal(c.workers_dev,false);assert.equal(c.preview_urls,false);assert.deepEqual(c.triggers.crons,[]);
 assert.equal(c.observability.enabled,true);assert.deepEqual(c.vars,disabled);
 assert.equal(c.d1_databases[0].database_id,'9738a051-d914-42d0-8e7b-8098ef2b959d');
 assert.equal(c.r2_buckets[0].bucket_name,'chatgun-media-production');
});
