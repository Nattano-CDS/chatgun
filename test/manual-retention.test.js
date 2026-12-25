import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {TestD1,environment,jsonRequest} from './helpers/d1.js';
import {manualRetentionEnabled,manualRetentionPreview,executeManualRetention} from '../functions/_lib/manual-retention.js';
import {onRequest} from '../functions/api/social/[[path]].js';

const active=db=>({...environment(db),DEPLOYMENT_ENVIRONMENT:'production',MANUAL_RETENTION_ENABLED:'true',ADMIN_CLOUDFLARE_ACCESS_REQUIRED:'true',SOCIAL_APP_ENABLED:'true',MODERATION_TOOLS_ENABLED:'true'});
const now=2000000;
test('manual preview is read-only and removes only matched expired records after exact confirmation',async()=>{
 const db=new TestD1({throughMigration:'0021_eligibility_review_requests.sql'}),env=active(db);
 try{
  db.exec("INSERT INTO rate_limits(scope,key_hash,window_start,count,expires_at)VALUES('t','expired',1,1,100),('t','active',1,1,3000000)");
  const p=await manualRetentionPreview(env,now);
  assert.equal(p.privacyCount,1);assert.equal(p.privacy.rateLimits,1);
  assert.equal((await db.prepare('SELECT COUNT(*) count FROM rate_limits').first()).count,2);
  const request={kind:'privacy',cutoff:now,expectedCount:1,confirmation:'DELETE EXPIRED'};
  await assert.rejects(executeManualRetention(env,{...request,confirmation:'incorrect'},now),/invalid_confirmation/);
  await assert.rejects(executeManualRetention(env,{...request,expectedCount:2},now),/preview_changed/);
  await assert.rejects(executeManualRetention(env,{...request,cutoff:now-301},now),/invalid_confirmation/);
  const result=await executeManualRetention(env,request,now);
  assert.equal(result.affected,1);
  assert.equal((await db.prepare("SELECT key_hash FROM rate_limits").first()).key_hash,'active');
  await assert.rejects(executeManualRetention(env,request,now),/preview_changed/);
 }finally{db.close();}
});

test('manual media batch is bounded and cannot delete active or future objects',async()=>{
 const db=new TestD1({throughMigration:'0021_eligibility_review_requests.sql'}),env=active(db);
 const deleted=[];env.MEDIA={async delete(key){deleted.push(key);}};
 try{
  db.exec("INSERT INTO users(id,status,created_at,updated_at)VALUES('u','active',1,1);INSERT INTO social_media(id,owner_user_id,object_key,purpose,content_type,byte_size,state,created_at)VALUES('active','u','active.png','gallery','image/png',1,'active',1);INSERT INTO media_deletion_queue(object_key,operation_id,next_attempt_at,created_at)VALUES('active.png','op',1,1),('future.png','op',3000000,1)");
  for(let i=0;i<6;i++)await db.prepare("INSERT INTO media_deletion_queue(object_key,operation_id,next_attempt_at,created_at)VALUES(?,'op',1,1)").bind('queued-'+i).run();
  const p=await manualRetentionPreview(env,now);
  assert.equal(p.mediaCount,4);assert.equal(deleted.length,0);
  const r=await executeManualRetention(env,{kind:'media',cutoff:now,expectedCount:4,confirmation:'DELETE EXPIRED'},now);
  assert.equal(r.affected,4);assert.deepEqual(deleted,['queued-0','queued-1','queued-2','queued-3']);
  assert.equal((await db.prepare("SELECT COUNT(*) count FROM media_deletion_queue WHERE completed_at IS NULL").first()).count,4);
  assert.ok(await db.prepare("SELECT 1 ok FROM social_media WHERE id='active'").first());
 }finally{db.close();}
});

test('manual feature requires exact production and Access flags, and endpoint rejects anonymous and cross-environment access',async()=>{
 const db=new TestD1({throughMigration:'0021_eligibility_review_requests.sql'}),env=active(db);
 const path='/api/social/moderation/manual-retention';
 try{
  for(const other of [{...env,MANUAL_RETENTION_ENABLED:'false'},{...env,DEPLOYMENT_ENVIRONMENT:'uat'},{...env,ADMIN_CLOUDFLARE_ACCESS_REQUIRED:'false'}]){
   assert.equal(manualRetentionEnabled(other),false);
   const r=await onRequest({env:other,request:new Request('https://chatgun.pages.dev'+path)});
   assert.equal(r.status,404);assert.equal((await r.json()).code,'feature_disabled');
  }
  const read=await onRequest({env,request:new Request('https://chatgun.pages.dev'+path)});
  assert.equal(read.status,401);
  const write=await onRequest({env,request:jsonRequest(path,{kind:'privacy',cutoff:now,expectedCount:1,confirmation:'DELETE EXPIRED'})});
  assert.equal(write.status,401);
 }finally{db.close();}
});
test('manual Admin control stays hidden without owner capability and requires explicit typed confirmation',()=>{
 const html=readFileSync('app/moderation.html','utf8'),js=readFileSync('app/moderation.js','utf8');
 assert.match(html,/data-load="manual-retention" hidden/);
 assert.match(js,/hidden=!grants.canRunManualRetention/);
 assert.match(js,/confirmation!=='DELETE EXPIRED'/);
 assert.match(js,/expectedCount,confirmation/);
});

test('actual owner handler requires signed Access, specific D1 role and CSRF before deleting',async()=>{
 const {base64Url}=await import('../functions/_lib/crypto.js');
 const {issueSession,unixTime}=await import('../functions/_lib/db.js');
 const ts=unixTime(),db=new TestD1({throughMigration:'0021_eligibility_review_requests.sql'});
 const owner='11111111-1111-4111-8111-111111111111';
 const issuer='https://chatgun-manual-fixture.cloudflareaccess.com',audience='a'.repeat(64),email='owner@example.test';
 const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const jwk={...await crypto.subtle.exportKey('jwk',pair.publicKey),kid:'manual-fixture',alg:'RS256',use:'sig'};
 const encode=value=>base64Url(new TextEncoder().encode(JSON.stringify(value)));
 const body=encode({alg:'RS256',kid:jwk.kid})+'.'+encode({iss:issuer,aud:[audience],type:'app',sub:'test-owner',email,iat:ts-5,nbf:ts-5,exp:ts+1800});
 const token=body+'.'+base64Url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,new TextEncoder().encode(body)));
 const original=globalThis.fetch;
 globalThis.fetch=async url=>{assert.equal(url,issuer+'/cdn-cgi/access/certs');return Response.json({keys:[jwk]});};
 try{
  await db.prepare("INSERT INTO users(id,display_name,status,created_at,updated_at)VALUES(?,'Fixture','active',?,?)").bind(owner,ts,ts).run();
  const login=await issueSession(db,owner,ts);
  const env={...active(db),ADMIN_ACCESS_ISSUER:issuer,ADMIN_ACCESS_AUDIENCE:audience,ADMIN_ACCESS_EMAIL:email,ADMIN_ACCESS_OWNER_USER_ID:owner};
  const path='/api/social/moderation/manual-retention';
  const request=(opts={})=>{
   const headers={cookie:'__Host-cg_session='+login.token+'; __Host-cg_csrf='+login.csrf,...(opts.jwt===false?{}:{'cf-access-jwt-assertion':token}),...(opts.csrf?{'x-csrf-token':login.csrf}:{})};
   return onRequest({env,request:opts.data?jsonRequest(path,opts.data,headers):new Request('https://chatgun.pages.dev'+path,{headers})});
  };
  assert.equal((await request()).status,403,'no role');
  await db.prepare("INSERT INTO moderation_access_grants(id,user_id,role,grant_reason,granted_at,expires_at)VALUES('m-grant',?,'moderation_admin','Local test only',?,?)").bind(owner,ts,ts+3600).run();
  assert.equal((await request({jwt:false})).status,403,'no Access');
  await db.prepare("INSERT INTO rate_limits(scope,key_hash,window_start,count,expires_at)VALUES('test','expired',1,1,?)").bind(ts-60).run();
  const read=await request();assert.equal(read.status,200,await read.clone().text());const preview=await read.json();assert.equal(preview.privacyCount,1);
  const data={kind:'privacy',cutoff:preview.cutoff,expectedCount:preview.privacyCount,confirmation:'DELETE EXPIRED'};
  assert.equal((await request({data})).status,403,'CSRF required');
  const response=await request({data,csrf:true});assert.equal(response.status,200,await response.clone().text());assert.equal((await response.json()).affected,1);
  assert.equal(await db.prepare("SELECT 1 present FROM rate_limits WHERE key_hash='expired'").first(),null);
  const audit=await db.prepare("SELECT COUNT(*) count FROM administration_access_events WHERE purpose LIKE 'manual_retention_%'").first();assert.equal(audit.count,3);
  await db.prepare("UPDATE moderation_access_grants SET revoked_at=?,revocation_reason='Test revocation' WHERE id='m-grant'").bind(ts).run();
  assert.equal((await request()).status,403,'revocation still enforced');
 }finally{globalThis.fetch=original;db.close();}
});
