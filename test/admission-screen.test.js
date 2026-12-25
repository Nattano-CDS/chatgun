import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { AGE_DECLARATION_COOKIE, ageDeclarationCookie, adultDeclarationRequired, publicRegistrationEnabled, verifiedAgeDeclaration } from '../functions/_lib/admission-screen.js';
import { onRequest } from '../functions/api/auth/[[path]].js';
import { TestD1, environment, jsonRequest, cookieValue } from './helpers/d1.js';
import { sha256 } from '../functions/_lib/crypto.js';

const stamp = Math.floor(Date.now()/1000);
const production = db => ({ ...environment(db), DEPLOYMENT_ENVIRONMENT: 'production', OAUTH_LOGIN_ENABLED:'true', OAUTH_ENABLED_PROVIDERS:'line', BETA_INVITATION_REGISTRATION_ENABLED:'true' });
const qualified = db => ({ ...production(db), BETA_INVITATION_REGISTRATION_ENABLED:'false', PUBLIC_21_PLUS_DECLARATION_ENABLED:'true', PUBLIC_21_PLUS_REGISTRATION_APPROVED:'true', ACCEPTANCE_FLOW_ENABLED:'true', ADULT_NOTICE_VERSION:'adult-public-21plus-v1', TERMS_VERSION:'terms-public-v1', PRIVACY_VERSION:'privacy-public-v1' });
const cookieHeader = (state, declaration) => '__Host-cg_oauth='+encodeURIComponent(state)+(declaration ? '; '+AGE_DECLARATION_COOKIE+'='+encodeURIComponent(declaration) : '');
const callbackRequest = (state, declaration) => new Request('https://chatgun.pages.dev/api/auth/oauth/line/callback?state='+encodeURIComponent(state)+'&code=synthetic-code',{headers:{cookie:cookieHeader(state,declaration)}});
const one = (db, table) => db.database.prepare('SELECT count(*) n FROM '+table).get().n;

test('Production signup fails closed unless public 21+ release separately qualified; owner pilot and UAT notices do not qualify', () => {
  assert.equal(adultDeclarationRequired(production(null)),true);
  assert.equal(publicRegistrationEnabled(production(null)),false);
  const env=qualified(null);
  assert.equal(publicRegistrationEnabled(env),true);
  for (const patch of [
    {PUBLIC_21_PLUS_REGISTRATION_APPROVED:'false'}, {PUBLIC_21_PLUS_DECLARATION_ENABLED:'false'},
    {NEW_ACCOUNT_REGISTRATION_ENABLED:'false'}, {ACCEPTANCE_FLOW_ENABLED:'false'},
    {ADULT_NOTICE_VERSION:'adult-public-v1'}, {ADULT_NOTICE_VERSION:'adult-owner-pilot-21plus-v1'}, {TERMS_VERSION:'terms-private-uat-v1'},
    {TERMS_VERSION:'terms-beta-2026-10-20-rc1'}, {PRIVACY_VERSION:'privacy-beta-2026-10-20-rc1'}, {ADULT_NOTICE_VERSION:'adult-21plus-owner-pilot-v1'}, {BETA_INVITATION_REGISTRATION_ENABLED:'true'}, {PRIVACY_VERSION:'draft-v1'}, {RATE_LIMIT_PEPPER:''}, {UAT_PRIVATE_COHORT_REQUIRED:'true'},
  ]) assert.equal(publicRegistrationEnabled({...env,...patch}),false,JSON.stringify(patch));
  assert.equal(publicRegistrationEnabled({NEW_ACCOUNT_REGISTRATION_ENABLED:'true'}),true,'legacy isolated test fixture');
});

test('signed self-declaration is bound to exact OAuth state, notice, origin, TTL, and an explicit boolean true', async()=>{
  const env=qualified(null), request=jsonRequest('/api/auth/oauth/line/start',{confirmedAdult:true});
  const value=await ageDeclarationCookie(request,env,'state-one',true,stamp);
  assert.match(value,/HttpOnly/); assert.match(value,/Secure/); assert.match(value,/SameSite=Lax/); assert.match(value,/Max-Age=600/);
  const marker=decodeURIComponent(value.match(/^[^=]+=([^;]+)/)[1]);
  const cb=callbackRequest('state-one',marker);
  assert.deepEqual(await verifiedAgeDeclaration(cb,env,'state-one',stamp),{noticeVersion:'adult-public-21plus-v1',declaredAt:stamp});
  assert.equal(await verifiedAgeDeclaration(cb,env,'state-two',stamp),null);
  assert.equal(await verifiedAgeDeclaration(cb,{...env, ADULT_NOTICE_VERSION:'adult-public-21plus-v2'},'state-one',stamp),null);
  assert.equal(await verifiedAgeDeclaration(cb,env,'state-one',stamp+600),null);
  assert.equal(await verifiedAgeDeclaration(cb,env,'state-one',stamp-1),null);
  const tail=marker.endsWith('A')?'B':'A';
  assert.equal(await verifiedAgeDeclaration(callbackRequest('state-one',marker.slice(0,-1)+tail),env,'state-one',stamp),null);
  assert.equal(await verifiedAgeDeclaration(new Request('https://different.example/api/auth/oauth/line/callback',{headers:{cookie:cookieHeader('state-one',marker)}}),env,'state-one',stamp),null);
  for(const input of [false,undefined,'true',1]) assert.match(await ageDeclarationCookie(request,env,'state-one',input,stamp),/Max-Age=0/);
});

function providerMock(env,auth,subject) {
  globalThis.fetch=async input=>{
    const url=String(input);
    if(url==='https://api.line.me/oauth2/v2.1/token')return Response.json({access_token:'synthetic-access',id_token:'synthetic-id'});
    if(url==='https://api.line.me/oauth2/v2.1/verify')return Response.json({iss:'https://access.line.me',aud:env.LINE_CLIENT_ID,nonce:auth.searchParams.get('nonce'),exp:stamp+300,iat:stamp,sub:subject,name:'Synthetic Test'});
    throw new Error('Unexpected outbound request');
  };
}
async function start(env,confirmedAdult,invitationCode='') {
  globalThis.fetch=async input=>{
    assert.match(String(input),/turnstile\/v0\/siteverify/);
    return Response.json({success:true,hostname:'chatgun.pages.dev',action:'auth_start'});
  };
  const result=await onRequest({env,request:jsonRequest('/api/auth/oauth/line/start',{turnstileToken:'synthetic-token',confirmedAdult,invitationCode})});
  assert.equal(result.status,200,await result.clone().text());
  return {auth:new URL((await result.json()).authorizationUrl),state:cookieValue(result,'__Host-cg_oauth'),declaration:cookieValue(result,AGE_DECLARATION_COOKIE)};
}
async function finish(env,flow,subject,declaration=flow.declaration) {
  providerMock(env,flow.auth,subject);
  return onRequest({env,request:callbackRequest(flow.state,declaration)});
}
function sessionRequest(path,session,csrf,body) {
  const headers={cookie:'__Host-cg_session='+session+'; __Host-cg_csrf='+csrf,'x-csrf-token':csrf};
  return body===undefined ? new Request('https://chatgun.pages.dev'+path,{headers}) : jsonRequest(path,body,headers);
}

test('new OAuth account cannot be created without confirmation, with forged or mismatched state marker, or after flag closure',async()=>{
  const db=new TestD1({throughMigration:"0021_eligibility_review_requests.sql"}),env=qualified(db),original=globalThis.fetch;
  try {
    for (const input of [false,'true',undefined]) {
      const response=await finish(env,await start(env,input),'unknown-'+String(input));
      assert.match(response.headers.get('location'),/auth_error=age_confirmation_required/);
      assert.equal(one(db,'users'),0); assert.equal(one(db,'age_assurance_events'),0);
    }
    const oneFlow=await start(env,true),otherFlow=await start(env,true);
    const mismatch=await finish(env,otherFlow,'mismatch',oneFlow.declaration);
    assert.match(mismatch.headers.get('location'),/age_confirmation_required/);
    const good=await start(env,true);
    const shut=await finish({...env,NEW_ACCOUNT_REGISTRATION_ENABLED:'false'},good,'closed');
    assert.match(shut.headers.get('location'),/registration_closed/);
    assert.equal(one(db,'users'),0);assert.equal(one(db,'sessions'),0);
  } finally {globalThis.fetch=original;db.close();}
});

test('one confirmation records a versioned self-declaration atomically; acceptance still requires policies but not another age checkbox',async()=>{
  const db=new TestD1({throughMigration:"0021_eligibility_review_requests.sql"}),env=qualified(db),original=globalThis.fetch;
  try {
    const f=await start(env,true);
    const response=await finish(env,f,'new-subject');
    assert.equal(response.headers.get('location'),'/acceptance');
    assert.equal(one(db,'users'),1); assert.equal(one(db,'age_assurance_events'),1);
    assert.equal(one(db,'account_acceptances'),0);
    const event=db.database.prepare('SELECT * FROM age_assurance_events').get();
    assert.equal(event.age_band,'adult_18_plus'); assert.equal(event.method,'self_declaration');assert.equal(event.notice_version,env.ADULT_NOTICE_VERSION);
    const session=cookieValue(response,'__Host-cg_session'),csrf=cookieValue(response,'__Host-cg_csrf');
    const status=await onRequest({env,request:sessionRequest('/api/auth/acceptance',session,csrf)});
    const acceptanceStatus=await status.json(); assert.equal(acceptanceStatus.adultAlreadyDeclared,true); assert.equal(acceptanceStatus.minimumAge,21);
    const body={acceptedTerms:true,acknowledgedPrivacy:true,adultNoticeVersion:env.ADULT_NOTICE_VERSION,termsVersion:env.TERMS_VERSION,privacyVersion:env.PRIVACY_VERSION};
    const bad=await onRequest({env,request:sessionRequest('/api/auth/acceptance',session,csrf,{...body,acceptedTerms:false})});
    assert.equal(bad.status,400);
    const good=await onRequest({env,request:sessionRequest('/api/auth/acceptance',session,csrf,body)});
    assert.equal(good.status,200,await good.clone().text());
    assert.equal(one(db,'age_assurance_events'),1);
    assert.equal(db.database.prepare('SELECT adult_declared_at FROM account_acceptances').get().adult_declared_at,event.declared_at);
    assert.equal(db.database.prepare('SELECT account_state FROM users').get().account_state,'pending_onboarding');
  } finally {globalThis.fetch=original;db.close();}
});

test('known identity and invitation-only pilot still work without public declaration; closed config and OTP do not admit',async()=>{
  const db=new TestD1({throughMigration:"0021_eligibility_review_requests.sql"}),env=production(db),original=globalThis.fetch;
  try {
    const config=await onRequest({env,request:new Request('https://chatgun.pages.dev/api/auth/config')});
    const body=await config.json(); assert.equal(body.newAccountRegistrationEnabled,false);assert.equal(body.publicAgeDeclarationRequired,false);assert.equal(body.invitationOnlyRegistrationEnabled,true);
    for(const path of ['/api/auth/otp/start','/api/auth/otp/verify']) {
      const resp=await onRequest({env:{...qualified(db),EMAIL_OTP_ENABLED:'true'},request:jsonRequest(path,{channel:'email'})});
      assert.equal(resp.status,404);assert.equal((await resp.json()).code,'otp_disabled');
    }
    const refused=await finish(env,await start(env,true),'unknown');
    assert.match(refused.headers.get('location'),/registration_closed/);
    db.database.prepare("INSERT INTO users(id,display_name,status,created_at,updated_at) VALUES ('existing','Synthetic Existing','active',?,?)").run(stamp,stamp);
    db.database.prepare("INSERT INTO identities(provider,subject,user_id,email_verified,created_at,last_login_at) VALUES ('line','known','existing',0,?,?)").run(stamp,stamp);
    const known=await finish(env,await start(env,false),'known');assert.equal(known.status,303);assert.ok(cookieValue(known,'__Host-cg_session'));
    const code='A'.repeat(43);
    await db.prepare("INSERT INTO beta_invitations(id,token_hash,label,max_uses,expires_at,created_at) VALUES ('test-invite',?,'synthetic',1,?,?)").bind(await sha256(code),stamp+3600,stamp).run();
    const invited=await finish(env,await start(env,false,code),'invited');assert.equal(invited.status,303);assert.ok(cookieValue(invited,'__Host-cg_session'));
    assert.equal(db.database.prepare("SELECT count(*) n FROM beta_enrollments WHERE status='pending_age'").get().n,1);
    assert.equal(one(db,'age_assurance_events'),0);
  } finally {globalThis.fetch=original;db.close();}
});

test('mobile-friendly single checkbox, no DOB, no persistent client storage, no repeat after recorded admission',()=>{
  const html=readFileSync('signup.html','utf8'),js=readFileSync('signup.js','utf8'),css=readFileSync('signup.css','utf8');
  const acceptance=readFileSync('acceptance.js','utf8');
  assert.match(html,/id="admission-screen"[^>]* hidden/);
  assert.match(html,/type="checkbox" id="adult-declaration"/);
  assert.match(html,/อายุ 21 ปีบริบูรณ์ขึ้นไป/);
  assert.doesNotMatch(html,/type="date"|admission-dob/);
  assert.match(js,/confirmedAdult: authConfig\?\.publicAgeDeclarationRequired === true && \$\("adult-declaration"\)\.checked/);
  assert.doesNotMatch(js,/localStorage|sessionStorage|dateOfBirth/);
  assert.match(css,/\.age-confirmation [^{]*\{[^}]*min-height: 48px/);
  assert.match(acceptance,/adultAlreadyDeclared = status\.adultAlreadyDeclared === true/);
});

test('a prior 18+ declaration cannot satisfy the new 21+ notice, and known age holds cannot be removed by a new checkbox',async()=>{
  const db=new TestD1({throughMigration:"0021_eligibility_review_requests.sql"}),env=qualified(db),original=globalThis.fetch;
  try {
    const {issueSession}=await import('../functions/_lib/db.js');
    await db.prepare("INSERT INTO users(id,display_name,status,account_state,created_at,updated_at) VALUES ('old-member','Synthetic','active','pending_acceptance',?,?)").bind(stamp,stamp).run();
    await db.prepare("INSERT INTO age_assurance_events(id,user_id,age_band,method,notice_version,declared_at) VALUES ('old-declaration','old-member','adult_18_plus','self_declaration','adult-public-v1',?)").bind(stamp-10).run();
    const session=await issueSession(db,'old-member',stamp);
    const receive=await onRequest({env,request:sessionRequest('/api/auth/acceptance',session.token,session.csrf)});
    const status=await receive.json();assert.equal(status.minimumAge,21);assert.equal(status.adultAlreadyDeclared,false);
    const body={acceptedTerms:true,acknowledgedPrivacy:true,adultNoticeVersion:env.ADULT_NOTICE_VERSION,termsVersion:env.TERMS_VERSION,privacyVersion:env.PRIVACY_VERSION};
    const missing=await onRequest({env,request:sessionRequest('/api/auth/acceptance',session.token,session.csrf,body)});
    assert.equal(missing.status,403);assert.equal((await missing.json()).code,'underage_not_eligible');
    await db.prepare("INSERT INTO member_age_safety_holds(user_id,age_band,state,notice_version,declared_at,updated_at) VALUES ('old-member','18_19','held',?,?,?)").bind(env.ADULT_NOTICE_VERSION,stamp,stamp).run();
    const held=await onRequest({env,request:sessionRequest('/api/auth/acceptance',session.token,session.csrf,{...body,confirmedAdult:true})});
    assert.equal(held.status,403);assert.equal((await held.json()).code,'age_safety_review_required');
    assert.equal(one(db,'account_acceptances'),0);
  } finally {globalThis.fetch=original;db.close();}
});

test('all three public OAuth providers enforce 21+ admission and only save declared evidence', async()=>{
  const db=new TestD1({throughMigration:'0021_eligibility_review_requests.sql'});
  const env={...qualified(db),OAUTH_ENABLED_PROVIDERS:'line,google,facebook',FACEBOOK_EMAIL_ENABLED:'false',LINE_EMAIL_ENABLED:'false'};
  const original=globalThis.fetch;
  const {base64Url}=await import('../functions/_lib/crypto.js');
  const keys=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  const jwk=await crypto.subtle.exportKey('jwk',keys.publicKey); jwk.kid='public-admission-synthetic';
  const encode=x=>base64Url(new TextEncoder().encode(JSON.stringify(x)));
  try {
    const config=await (await onRequest({env,request:new Request('https://chatgun.pages.dev/api/auth/config')})).json();
    assert.deepEqual(config.oauthProviders,['line','google','facebook']);
    assert.equal(config.publicAgeDeclarationRequired,true);
    let count=0;
    for(const provider of ['line','google','facebook']) {
      for(const confirmedAdult of [false,true]) {
        globalThis.fetch=async input=>{
          assert.match(String(input),/turnstile\/v0\/siteverify/);
          return Response.json({success:true,hostname:'chatgun.pages.dev',action:'auth_start'});
        };
        const started=await onRequest({env,request:jsonRequest('/api/auth/oauth/'+provider+'/start',{confirmedAdult,turnstileToken:'synthetic-token'})});
        assert.equal(started.status,200,await started.clone().text());
        const authorization=new URL((await started.json()).authorizationUrl);
        const state=authorization.searchParams.get('state'),nonce=authorization.searchParams.get('nonce');
        const subject=provider+'-'+String(confirmedAdult);
        let idToken;
        if(provider==='google'){
          const header=encode({alg:'RS256',kid:jwk.kid});
          const payload=encode({iss:'https://accounts.google.com',aud:env.GOOGLE_CLIENT_ID,sub:subject,nonce,iat:stamp,exp:stamp+300,email:subject+'@example.test',email_verified:true,name:'Synthetic'});
          const signature=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',keys.privateKey,new TextEncoder().encode(header+'.'+payload));
          idToken=header+'.'+payload+'.'+base64Url(signature);
        }
        globalThis.fetch=async input=>{
          const u=String(input);
          if(u==='https://api.line.me/oauth2/v2.1/token')return Response.json({access_token:'synthetic-access',id_token:'synthetic-id'});
          if(u==='https://api.line.me/oauth2/v2.1/verify')return Response.json({iss:'https://access.line.me',aud:env.LINE_CLIENT_ID,nonce,exp:stamp+300,iat:stamp,sub:subject,name:'Synthetic'});
          if(u==='https://oauth2.googleapis.com/token')return Response.json({access_token:'synthetic-access',id_token:idToken});
          if(u==='https://www.googleapis.com/oauth2/v3/certs')return Response.json({keys:[jwk]});
          if(u.endsWith('/oauth/access_token'))return Response.json({access_token:'synthetic-access'});
          if(u.includes('/debug_token?'))return Response.json({data:{is_valid:true,app_id:env.FACEBOOK_CLIENT_ID,user_id:subject,expires_at:stamp+300}});
          if(u.includes('/me?'))return Response.json({id:subject,name:'Synthetic',email:'ignored@example.test'});
          throw Error('Unexpected provider request');
        };
        const declaration=cookieValue(started,AGE_DECLARATION_COOKIE);
        const callback=await onRequest({env,request:new Request('https://chatgun.pages.dev/api/auth/oauth/'+provider+'/callback?state='+encodeURIComponent(state)+'&code=synthetic-code',{headers:{cookie:cookieHeader(state,declaration)}})});
        if(!confirmedAdult){
          assert.match(callback.headers.get('location'),/age_confirmation_required/);
        }else{
          assert.equal(callback.headers.get('location'),'/acceptance');
          count++;
        }
        assert.equal(one(db,'users'),count);
        assert.equal(one(db,'age_assurance_events'),count);
        assert.equal(one(db,'account_acceptances'),0);
      }
    }
    const rows=db.database.prepare('SELECT provider, provider_email, email_verified FROM identities ORDER BY provider').all();
    assert.deepEqual(rows.map(r=>r.provider),['facebook','google','line']);
    assert.equal(rows[0].provider_email,null);assert.equal(rows[2].provider_email,null);
    assert.equal(rows[1].email_verified,1);
  }finally{globalThis.fetch=original;db.close()}
});
