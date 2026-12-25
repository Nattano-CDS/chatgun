import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { issueSession, unixTime } from '../functions/_lib/db.js';
import { publicRegistrationEnabled } from '../functions/_lib/admission-screen.js';
import { onRequest } from '../functions/api/social/[[path]].js';
import { TestD1, environment, jsonRequest } from './helpers/d1.js';

const qualified = db => ({
  ...environment(db),
  DEPLOYMENT_ENVIRONMENT:'production',
  OAUTH_LOGIN_ENABLED:'true', OAUTH_ENABLED_PROVIDERS:'line,google',
  PUBLIC_21_PLUS_DECLARATION_ENABLED:'true', PUBLIC_21_PLUS_REGISTRATION_APPROVED:'true',
  NEW_ACCOUNT_REGISTRATION_ENABLED:'true', BETA_INVITATION_REGISTRATION_ENABLED:'false',
  ACCEPTANCE_FLOW_ENABLED:'true', SOCIAL_APP_ENABLED:'true', ADULT_ONBOARDING_ENABLED:'true',
  ADULT_NOTICE_VERSION:'adult-public-21plus-v1', TERMS_VERSION:'terms-public-v1', PRIVACY_VERSION:'privacy-public-v1',
  // Deliberately misconfigure legacy capabilities to test fail-closed behavior.
  PUBLIC_DISCOVERY_ENABLED:'true', FRIEND_REQUESTS_ENABLED:'true', MESSAGING_ENABLED:'true',
  MEDIA_UPLOAD_ENABLED:'true', PRESENCE_ENABLED:'true', RATINGS_ENABLED:'true',
  IDENTITY_VERIFICATION_ENABLED:'true', SENSITIVE_CONTENT_ENABLED:'true',
});
async function seed(db, env, id, active=false) {
  const now=unixTime();
  await db.prepare("INSERT INTO users(id,display_name,status,account_state,created_at,updated_at) VALUES (?,?,'active',?,?,?)").bind(id,id,active?'active':'pending_onboarding',now,now).run();
  await db.prepare("INSERT INTO age_assurance_events(id,user_id,age_band,method,notice_version,declared_at) VALUES (?,?,'adult_18_plus','self_declaration',?,?)").bind('age-'+id,id,env.ADULT_NOTICE_VERSION,now).run();
  await db.prepare("INSERT INTO account_acceptances(id,user_id,adult_notice_version,terms_version,privacy_version,adult_declared_at,terms_accepted_at,privacy_acknowledged_at,accepted_at) VALUES (?,?,?,?,?,?,?,?,?)").bind('accept-'+id,id,env.ADULT_NOTICE_VERSION,env.TERMS_VERSION,env.PRIVACY_VERSION,now,now,now,now).run();
  if (active) await db.prepare("INSERT INTO member_profiles(user_id,age_assurance_id,name,gender,bio,interests,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)").bind(id,'age-'+id,id,'ไม่ระบุ','legacy-bio','legacy-interests',now,now).run();
  return issueSession(db,id,now);
}
function call(env,path,session,body) {
  const headers=session ? {cookie:`__Host-cg_session=${session.token}; __Host-cg_csrf=${session.csrf}`,'x-csrf-token':session.csrf} : {};
  return onRequest({env,request:body===undefined ? new Request('https://chatgun.pages.dev'+path,{headers}) : jsonRequest(path,body,headers)});
}
test('public account-only phase stores only a display name and preserves legacy details on edit',async()=>{
  const db=new TestD1({throughMigration:'0021_eligibility_review_requests.sql'}),env=qualified(db);
  try {
    const newMember=await seed(db,env,'new'),existing=await seed(db,env,'existing',true);
    assert.equal(publicRegistrationEnabled({...env,BETA_ENROLLMENT_REQUIRED:'true'}),false);
    assert.equal(publicRegistrationEnabled(env),true);
    const created=await call(env,'/api/social/onboarding/member',newMember,{name:'New Private Name',gender:'เกย์',bio:'discard this',interests:'discard these'});
    assert.equal(created.status,201,await created.clone().text());
    assert.deepEqual((await created.json()).profile,{user_id:'new',name:'New Private Name'});
    const row=db.database.prepare("SELECT gender,bio,interests,discovery_visible FROM member_profiles WHERE user_id='new'").get();
    assert.deepEqual({...row},{gender:'ไม่ระบุ',bio:'',interests:'',discovery_visible:0});
    const own=await call(env,'/api/social/profile',newMember);
    assert.deepEqual((await own.json()).profile,{user_id:'new',name:'New Private Name'});
    assert.equal((await call(env,'/api/social/profile?user=existing',newMember)).status,404);
    const updated=await call(env,'/api/social/profile',existing,{action:'edit',name:'Updated Name',gender:'หญิง',bio:'replacement',interests:'replacement'});
    assert.equal(updated.status,200,await updated.clone().text());
    assert.deepEqual((await updated.json()).profile,{user_id:'existing',name:'Updated Name'});
    assert.deepEqual({...db.database.prepare("SELECT gender,bio,interests FROM member_profiles WHERE user_id='existing'").get()},{gender:'ไม่ระบุ',bio:'legacy-bio',interests:'legacy-interests'});
    assert.equal((await call(env,'/api/social/profile',existing,{action:'contact_privacy',enabled:true})).status,404);
  } finally {db.close();}
});
test('account-only gates block legacy social surfaces and remain active when signup is closed',async()=>{
  const db=new TestD1({throughMigration:'0021_eligibility_review_requests.sql'}),env=qualified(db);
  try {
    const member=await seed(db,env,'member',true);
    for (const config of [env,{...env,NEW_ACCOUNT_REGISTRATION_ENABLED:'false'}]) {
      const result=await call(config,'/api/social/config');
      const caps=await result.json();assert.equal(caps.publicAccountOnly,true);
      for(const name of ['publicDiscoveryEnabled','friendRequestsEnabled','messagingEnabled','mediaUploadEnabled','ratingsEnabled','identityVerificationEnabled','sensitiveContentEnabled','onlineStatusEnabled']) assert.equal(caps[name],false,name);
      for(const path of ['discovery','relationships','blocks','messages','conversations','albums/access','chat-assets','upload-quotas','gallery','media/test','chat/media/test','ratings','verification','online']) {
        const response=await call(config,'/api/social/'+path,member);
        assert.equal(response.status,404,path);
        assert.equal((await response.json()).code,'feature_disabled',path);
      }
      assert.equal((await call(config,'/api/social/profile',member)).status,200);
    }
    const held=unixTime();
    await db.prepare("INSERT INTO member_age_safety_holds(user_id,age_band,state,notice_version,declared_at,updated_at) VALUES ('member','18_19','held',?,?,?)").bind(env.ADULT_NOTICE_VERSION,held,held).run();
    const deny=await call(env,'/api/social/profile',member);assert.equal(deny.status,403);
  } finally {db.close();}
});
test('account-only mobile view has only one requested profile field and routes before social UI starts',()=>{
  const html=readFileSync('app/index.html','utf8'),js=readFileSync('app/social.js','utf8');
  const form=html.match(/<form id="public-profile-form"[\s\S]*?<\/form>/)?.[0];
  assert.ok(form);
  assert.equal((form.match(/<input /g)||[]).length,1);
  assert.match(form,/name="name"/);
  assert.doesNotMatch(form,/name="(?:gender|bio|interests|dateOfBirth)"/);
  assert.match(js,/if \(state\.config\.publicAccountOnly\) \{\s+await initializePublicAccount\(\);\s+return;/);
});

test('public policy build approval is separate and pinned to exact reviewed documents',async()=>{
  const {approvedPublicAccount,PUBLIC_ACCOUNT_POLICY_DIR}=await import('../scripts/lib/public-account-release.mjs');
  const {mkdtempSync,mkdirSync,copyFileSync,writeFileSync,rmSync}=await import('node:fs');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const receipt=JSON.parse(readFileSync(join(PUBLIC_ACCOUNT_POLICY_DIR,'policy-release-public.json'),'utf8'));
  if(receipt.ownerApproved!==true) assert.throws(()=>approvedPublicAccount(),/Public policy owner approval is required/);
  else if(receipt.qualifiedReviewConfirmedByOwner!==true) assert.throws(()=>approvedPublicAccount(),/Qualified policy review confirmation is required/);
  else if(receipt.retentionAndIncidentResponseConfirmedByOwner!==true) assert.throws(()=>approvedPublicAccount(),/Retention and incident response confirmation is required/);
  else assert.equal(approvedPublicAccount().scope,'public-21plus-line-google-account-only');
  // Independently assert that the checked-in manifest describes the exact source
  // files, including while it remains a draft.
  const {createHash}=await import('node:crypto');
  for(const [file,hash] of Object.entries(receipt.files)) assert.equal(createHash('sha256').update(readFileSync(join(PUBLIC_ACCOUNT_POLICY_DIR,'policies',file))).digest('hex'),hash);
  const root=mkdtempSync(join(tmpdir(),'cg-public-policy-test-'));
  try{
    const dir=join(root,PUBLIC_ACCOUNT_POLICY_DIR);mkdirSync(join(dir,'policies'),{recursive:true});
    for(const page of Object.keys(receipt.files))copyFileSync(join(PUBLIC_ACCOUNT_POLICY_DIR,'policies',page),join(dir,'policies',page));
    // Synthetic receipt is intentionally temporary. It must not approve repository
    // documents or pass as evidence of a human's actual review.
    const synthetic={...receipt,ownerApproved:true,qualifiedReviewConfirmedByOwner:true,retentionAndIncidentResponseConfirmedByOwner:true,effectiveDate:'2026-12-25',confirmationSource:'synthetic unit test only'};
    const write=value=>writeFileSync(join(dir,'policy-release-public.json'),JSON.stringify(value));
    for(const patch of [{scope:'line-owner-pilot'},{ownerApproved:false},{qualifiedReviewConfirmedByOwner:false},{retentionAndIncidentResponseConfirmedByOwner:false},{effectiveDate:'2099-12-25'},{confirmationSource:null}]){
      write({...synthetic,...patch});assert.throws(()=>approvedPublicAccount(root,Date.parse('2026-12-25T02:00:00Z')));
    }
    write(synthetic);assert.equal(approvedPublicAccount(root,Date.parse('2026-12-25T02:00:00Z')).scope,'public-21plus-line-google-account-only');
    writeFileSync(join(dir,'policies','privacy.html'),'changed policy');assert.throws(()=>approvedPublicAccount(root,Date.parse('2026-12-25T02:00:00Z')),/Approved public legal text changed/);
  }finally{rmSync(root,{recursive:true});}
});
