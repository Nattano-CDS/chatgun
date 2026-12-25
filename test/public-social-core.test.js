import assert from 'node:assert/strict';
import test from 'node:test';
import {issueSession, unixTime} from '../functions/_lib/db.js';
import {publicSocialCoreMode, publicAccountOnlyMode, publicRegistrationEnabled, PUBLIC_SOCIAL_VERSIONS} from '../functions/_lib/admission-screen.js';
import {onRequest} from '../functions/api/social/[[path]].js';
import {TestD1,environment,jsonRequest} from './helpers/d1.js';
const envFor=db=>({...environment(db),DEPLOYMENT_ENVIRONMENT:'production',ADULT_NOTICE_VERSION:PUBLIC_SOCIAL_VERSIONS.adultNotice,TERMS_VERSION:PUBLIC_SOCIAL_VERSIONS.terms,PRIVACY_VERSION:PUBLIC_SOCIAL_VERSIONS.privacy,
  PUBLIC_21_PLUS_SOCIAL_APPROVED:'true',PUBLIC_21_PLUS_DECLARATION_ENABLED:'true',PUBLIC_21_PLUS_REGISTRATION_APPROVED:'true',NEW_ACCOUNT_REGISTRATION_ENABLED:'true',
  ACCEPTANCE_FLOW_ENABLED:'true',SOCIAL_APP_ENABLED:'true',ADULT_ONBOARDING_ENABLED:'true',FRIEND_REQUESTS_ENABLED:'true',MESSAGING_ENABLED:'true',
  PUBLIC_DISCOVERY_ENABLED:'true',PRESENCE_ENABLED:'true',MODERATION_TOOLS_ENABLED:'true',ACCOUNT_MODERATION_ENABLED:'true',MANUAL_RETENTION_ENABLED:'true',
  BETA_INVITATION_REGISTRATION_ENABLED:'false',BETA_ENROLLMENT_REQUIRED:'false',MEDIA_UPLOAD_ENABLED:'false',RATINGS_ENABLED:'false',IDENTITY_VERIFICATION_ENABLED:'false',SENSITIVE_CONTENT_ENABLED:'false'});
async function seed(db,env,id,newPolicy=true){
 const now=unixTime(),notice=newPolicy?env.ADULT_NOTICE_VERSION:'adult-public-21plus-v1';
 await db.prepare("INSERT INTO users(id,display_name,status,account_state,created_at,updated_at) VALUES (?,?,'active','active',?,?)").bind(id,id,now,now).run();
 await db.prepare("INSERT INTO age_assurance_events(id,user_id,age_band,method,notice_version,declared_at) VALUES (?,?,'adult_18_plus','self_declaration',?,?)").bind('age-'+id,id,notice,now).run();
 await db.prepare("INSERT INTO account_acceptances(id,user_id,adult_notice_version,terms_version,privacy_version,adult_declared_at,terms_accepted_at,privacy_acknowledged_at,accepted_at) VALUES (?,?,?,?,?,?,?,?,?)").bind('accept-'+id,id,notice,newPolicy?env.TERMS_VERSION:'terms-public-v1',newPolicy?env.PRIVACY_VERSION:'privacy-public-v1',now,now,now,now).run();
 await db.prepare("INSERT INTO member_profiles(user_id,age_assurance_id,name,gender,bio,interests,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)").bind(id,'age-'+id,id,'เกย์','hello','music',now,now).run();
 return issueSession(db,id,now);
}
function call(env,path,session,body){
 const headers=session?{cookie:`__Host-cg_session=${session.token}; __Host-cg_csrf=${session.csrf}`,'x-csrf-token':session.csrf}:{};
 return onRequest({env,request:body===undefined?new Request('https://chatgun.pages.dev'+path,{headers}):jsonRequest(path,body,headers)});
}
const path=(p)=>'/api/social/'+p;
test('release is fail-closed with missing approvals, wrong policy versions or unsafe legacy flags',async()=>{
 const env=envFor({});
 assert.equal(publicSocialCoreMode(env),true);assert.equal(publicAccountOnlyMode(env),false);assert.equal(publicRegistrationEnabled(env),true);
 for(const delta of [{PUBLIC_21_PLUS_SOCIAL_APPROVED:'false'},{TERMS_VERSION:'terms-public-v1'},{MEDIA_UPLOAD_ENABLED:'true'},{FRIEND_REQUESTS_ENABLED:'false'},{MODERATION_TOOLS_ENABLED:'false'},{BETA_ENROLLMENT_REQUIRED:'true'},{MANUAL_RETENTION_ENABLED:'false'}]){
  const bad={...env,...delta};assert.equal(publicSocialCoreMode(bad),false);assert.equal(publicAccountOnlyMode(bad),true);assert.equal(publicRegistrationEnabled(bad),false);
 }
 assert.equal(publicSocialCoreMode({...env,ADULT_NOTICE_VERSION:'adult-public-21plus-v1'}),false);
 assert.equal(publicAccountOnlyMode({...env,NEW_ACCOUNT_REGISTRATION_ENABLED:'false'}),false);
});
test('new policy is required for discovery and contacts; friends may message but not send media',async()=>{
 const db=new TestD1({throughMigration:'0021_eligibility_review_requests.sql'}),env=envFor(db);
 try {
  const a=await seed(db,env,'alice'),b=await seed(db,env,'bob'),old=await seed(db,env,'old',false);
  const caps=await (await call(env,path('config'))).json();
  assert.equal(caps.publicSocialCore,true);assert.equal(caps.messagingEnabled,true);assert.equal(caps.mediaUploadEnabled,false);
  const loc={action:'location',latitude:13.75631,longitude:100.50177,accuracy:35};
  for(const session of [a,b])assert.equal((await call(env,path('discovery'),session,loc)).status,200);
  const row=db.database.prepare("SELECT latitude,longitude,accuracy FROM member_profiles WHERE user_id='alice'").get();
  assert.deepEqual({...row},{latitude:13.76,longitude:100.5,accuracy:5000});
  await db.prepare("UPDATE member_profiles SET discovery_visible=1,latitude=13.76,longitude=100.5,accuracy=5000,located_at=? WHERE user_id='old'").bind(unixTime()).run();
  const people=(await (await call(env,path('discovery'),a)).json()).people;
  assert.deepEqual(people.map(p=>p.user_id),['bob']);assert.equal(people[0].gender,'ไม่ระบุ');assert.equal(people[0].distance,5000);assert.ok(!('latitude' in people[0]));
  assert.equal((await call(env,path('profile?user=old'),a)).status,404);
  assert.equal((await call(env,path('discovery'),old)).status,403);
  assert.equal((await call(env,path('messages'),a,{action:'send',target:'bob',body:'Hello'})).status,403);
  assert.equal((await call(env,path('relationships'),a,{action:'request',target:'old'})).status,404);
  assert.equal((await call(env,path('relationships'),a,{action:'request',target:'bob'})).status,200);
  assert.equal((await call(env,path('relationships'),b,{action:'accept',target:'alice'})).status,200);
  const sent=await call(env,path('messages'),a,{action:'send',target:'bob',body:'Hello'});assert.equal(sent.status,200,await sent.clone().text());
  const read=await call(env,path('messages?target=alice'),b);assert.equal(read.status,200,await read.clone().text());assert.equal((await read.json()).messages[0].body,'Hello');
  const inbox=await call(env,path('conversations'),b);assert.equal(inbox.status,200,await inbox.clone().text());assert.equal((await inbox.json()).conversations[0].last_message_body,'Hello');
  assert.equal((await call(env,path('messages'),a,{action:'send',target:'bob',mediaId:'legacy-media'})).status,404);
  for(const route of ['gallery','media/old','chat/media/old','chat-assets','ratings','verification','albums/access'])assert.equal((await call(env,path(route),a)).status,404,route);
  assert.equal((await call(env,path('reports'),a,{target:'bob',category:'spam',details:'test report'})).status,201);
  assert.equal((await call(env,path('blocks'),b,{action:'block',target:'alice'})).status,200);
  assert.equal((await call(env,path('messages?target=alice'),b)).status,403);
 }finally{db.close();}
});
test('approved social policy files are hash-pinned and a changed or unapproved receipt cannot build',async()=>{
 const {approvedPublicSocial,PUBLIC_SOCIAL_POLICY_DIR}=await import('../scripts/lib/public-social-release.mjs');
 const {mkdtempSync,mkdirSync,copyFileSync,writeFileSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const receipt=approvedPublicSocial();
 const root=mkdtempSync(join(tmpdir(),'chatgun-social-approval-'));
 try{
   const dir=join(root,PUBLIC_SOCIAL_POLICY_DIR);mkdirSync(join(dir,'policies'),{recursive:true});
   for(const file of Object.keys(receipt.files))copyFileSync(join(PUBLIC_SOCIAL_POLICY_DIR,'policies',file),join(dir,'policies',file));
   writeFileSync(join(dir,'policy-release-social.json'),JSON.stringify({...receipt,ownerApproved:false}));
   assert.throws(()=>approvedPublicSocial(root),/Social policy owner approval is required/);
   writeFileSync(join(dir,'policy-release-social.json'),JSON.stringify(receipt));
   assert.deepEqual(approvedPublicSocial(root).files,receipt.files);
   writeFileSync(join(dir,'policies','privacy.html'),'unapproved changed text');
   assert.throws(()=>approvedPublicSocial(root),/Approved public legal text changed/);
 }finally{rmSync(root,{recursive:true,force:true});}
});
