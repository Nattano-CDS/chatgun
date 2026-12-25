import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { admissionDecision, admissionHoldValid, admissionScreeningEnabled, publicRegistrationEnabled, screenAdmission } from '../functions/_lib/admission-screen.js';
import { bangkokDate } from '../functions/_lib/age.js';
import { onRequest } from '../functions/api/auth/[[path]].js';
import { TestD1, environment, jsonRequest, cookieValue } from './helpers/d1.js';

const mark = '__Host-cg_admission_hold';
const now = Date.parse('2026-12-24T17:10:00.000Z');
const screeningEnv = { DEPLOYMENT_ENVIRONMENT: 'uat', PUBLIC_AGE_SCREENING_ENABLED: 'true', RATE_LIMIT_PEPPER: 'synthetic-test-secret-only', NEW_ACCOUNT_REGISTRATION_ENABLED: 'true' };
const request = (dateOfBirth, headers = {}) => jsonRequest('/api/auth/admission-screen', { dateOfBirth }, headers);
const prod = db => ({ ...environment(db), DEPLOYMENT_ENVIRONMENT: 'production', PUBLIC_AGE_SCREENING_ENABLED: 'true', OAUTH_LOGIN_ENABLED: 'true', OAUTH_ENABLED_PROVIDERS: 'line', BETA_INVITATION_REGISTRATION_ENABLED: 'true' });

test('Bangkok-date boundaries distinguish blocked children, guardian review and closed adult registration', () => {
  assert.equal(bangkokDate(now), '2026-12-25');
  for (const [dob, expected] of [
    ['2013-12-26','under_minimum_age'], ['2013-12-25','guardian_review_required'],
    ['2008-12-26','guardian_review_required'], ['2008-12-25','guardian_review_required'],
    ['2006-12-26','guardian_review_required'], ['2006-12-25','registration_not_open'],
    ['2027-01-01','invalid_date'], ['2014-02-30','invalid_date'], ['', 'invalid_date'],
  ]) assert.equal(admissionDecision(dob, now), expected, dob);
});

test('screening is opt-in and isolated; Production cannot be enabled by either flag', () => {
  for (const DEPLOYMENT_ENVIRONMENT of ['production', '', 'unknown']) {
    const env = { ...screeningEnv, DEPLOYMENT_ENVIRONMENT };
    assert.equal(admissionScreeningEnabled(env), false);
    assert.equal(publicRegistrationEnabled(env), false);
  }
  assert.equal(publicRegistrationEnabled({ DEPLOYMENT_ENVIRONMENT: 'production', NEW_ACCOUNT_REGISTRATION_ENABLED: 'true' }), false);
  assert.equal(admissionScreeningEnabled({ ...screeningEnv, PUBLIC_AGE_SCREENING_ENABLED:'false' }), false);
  assert.equal(admissionScreeningEnabled(screeningEnv), true);
  assert.equal(publicRegistrationEnabled(screeningEnv), false);
  assert.equal(publicRegistrationEnabled({ NEW_ACCOUNT_REGISTRATION_ENABLED: 'true' }), true, 'maintain legacy isolated fixtures');
});

test('screening is closed on Production and fails closed when the signing secret is unavailable', async () => {
  const response = await screenAdmission(request('2010-05-01'), { ...screeningEnv, DEPLOYMENT_ENVIRONMENT:'production' }, now);
  assert.equal(response.status, 404);
  assert.equal((await response.json()).code, 'feature_disabled');
  assert.equal(response.headers.get('set-cookie'), null);
  const missing = await screenAdmission(request('2010-05-01'), { ...screeningEnv, RATE_LIMIT_PEPPER:'' }, now);
  assert.equal(missing.status, 503);
  assert.equal(missing.headers.get('set-cookie'), null);
});

test('underage/guardian responses do not include DOB, age-band, provider data, or an admission grant', async () => {
  for (const [dob, decision] of [['2014-01-01','under_minimum_age'],['2010-01-01','guardian_review_required'],['2007-01-01','guardian_review_required']]) {
    // No DB binding and no provider are supplied: the endpoint is stateless.
    const response = await screenAdmission(request(dob), screeningEnv, now);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(Object.keys(body).sort(), ['decision','message','registrationAvailable']);
    assert.equal(body.decision, decision);
    assert.equal(body.registrationAvailable, false);
    assert.ok(!JSON.stringify(body).includes(dob));
    const header = response.headers.get('set-cookie');
    assert.match(header,/HttpOnly/i); assert.match(header,/Secure/i);
    assert.match(header,/SameSite=Strict/i); assert.match(header,/Max-Age=900/i);
    assert.ok(!header.includes(dob) && !header.includes(decision));
    assert.match(cookieValue(response,mark),/^\d{10}\.[A-Za-z0-9_-]{43}$/);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});

test('short-lived generic marker prevents immediate retries, expires, and rejects tampered/cross-origin markers', async () => {
  const first = await screenAdmission(request('2010-03-01'), screeningEnv, now);
  const value = cookieValue(first,mark);
  const retry = request('1980-12-25', { cookie: mark+'='+encodeURIComponent(value) });
  const paused = await screenAdmission(retry, screeningEnv, now+1000);
  assert.equal(paused.status,429);
  assert.equal((await paused.json()).code,'screening_paused');
  assert.equal(await admissionHoldValid(retry,screeningEnv,Math.floor(now/1000)+900),false);
  const tail = value.endsWith('A') ? 'B' : 'A';
  const altered = request('1980-12-25', { cookie: mark+'='+encodeURIComponent(value.slice(0,-1)+tail) });
  assert.equal(await admissionHoldValid(altered,screeningEnv,Math.floor(now/1000)),false);
  const elsewhere = new Request('https://other.example/api/auth/admission-screen',{headers:{cookie:mark+'='+encodeURIComponent(value)}});
  assert.equal(await admissionHoldValid(elsewhere,screeningEnv,Math.floor(now/1000)),false);
});

test('adult self-declaration does not open registration, write a marker, or create a session', async () => {
  const response = await screenAdmission(request('1980-12-25'), screeningEnv, now);
  assert.deepEqual(await response.json(),{decision:'registration_not_open',message:'ระบบสมัครสมาชิกใหม่ยังไม่เปิดให้บริการ',registrationAvailable:false});
  assert.equal(response.headers.get('set-cookie'),null);
});

test('invalid and cross-origin data are rejected without writes or third-party requests', async () => {
  const db = new TestD1();
  const env = {...environment(db), ...screeningEnv};
  try {
    const invalid = await onRequest({env,request:request('2027-99-99')});
    assert.equal(invalid.status,400);
    const extra = await onRequest({env,request:jsonRequest('/api/auth/admission-screen',{dateOfBirth:'2010-01-01',parentEmail:'not-collected@example.test'})});
    assert.equal(extra.status,400);
    const cross = await onRequest({env,request:request('2007-01-01',{origin:'https://other.example'})});
    assert.equal(cross.status,403);
    assert.equal(db.database.prepare('SELECT count(*) n FROM users').get().n,0);
    assert.equal(db.database.prepare('SELECT count(*) n FROM identities').get().n,0);
    assert.equal(db.database.prepare('SELECT count(*) n FROM oauth_flows').get().n,0);
  } finally { db.close(); }
});

test('Production public signup and OTP fail closed but invitation login remains advertised',async()=>{
  const db = new TestD1();
  try {
    const env=prod(db);
    const result=await onRequest({env,request:new Request('https://chatgun.pages.dev/api/auth/config')});
    const config=await result.json();
    assert.equal(config.newAccountRegistrationEnabled,false);
    assert.equal(config.publicAgeScreeningEnabled,false);
    assert.equal(config.invitationOnlyRegistrationEnabled,true);
    assert.deepEqual(config.oauthProviders,['line']);
    assert.equal(config.safety.minorRegistrationEnabled,false);
    const otpEnv={ ...env, EMAIL_OTP_ENABLED:'true' };
    for (const url of ['/api/auth/otp/start','/api/auth/otp/verify']) {
      const response=await onRequest({env:otpEnv,request:jsonRequest(url,{channel:'email'})});
      assert.equal(response.status,403); assert.equal((await response.json()).code,'registration_closed');
    }
    assert.equal(db.database.prepare('SELECT count(*) n FROM users').get().n,0);
  } finally {db.close();}
});

test('signup screening is hidden by default, uses a dedicated explicit action and no local storage',()=>{
  const html=readFileSync('signup.html','utf8'); const js=readFileSync('signup.js','utf8');
  const css=readFileSync('signup.css','utf8');
  assert.match(html,/id="admission-screen"[^>]* hidden/);
  assert.match(html,/type="date" id="admission-dob" autocomplete="off"/);
  assert.match(html,/id="admission-result" role="status" aria-live="polite"/);
  assert.match(js,/\$\("admission-screen"\)\.hidden = !config\.publicAgeScreeningEnabled/);
  assert.match(js,/api\("\/api\/auth\/admission-screen", \{ dateOfBirth \}\)/);
  assert.match(js,/input\.value = ""/);
  assert.doesNotMatch(js,/localStorage|sessionStorage/);
  assert.match(css,/#admission-dob[^}]*min-height: 48px/);
  assert.match(css,/#admission-dob[^}]*font-size: 16px/);
});

test('direct Production OAuth callback cannot create a public account and preserves existing and invited sign-in', async () => {
  const db = new TestD1(); const originalFetch = globalThis.fetch;
  const env = prod(db);
  const timestamp = Math.floor(Date.now()/1000);
  const { sha256 } = await import('../functions/_lib/crypto.js');
  async function start(invitationCode = '') {
    globalThis.fetch = async input => {
      assert.match(String(input), /turnstile\/v0\/siteverify/);
      return Response.json({success:true,hostname:'chatgun.pages.dev',action:'auth_start'});
    };
    const r=await onRequest({env,request:jsonRequest('/api/auth/oauth/line/start',{turnstileToken:'synthetic-token',invitationCode})});
    assert.equal(r.status,200);
    return {auth:new URL((await r.json()).authorizationUrl),state:cookieValue(r,'__Host-cg_oauth')};
  }
  async function finish({auth,state}, subject) {
    globalThis.fetch=async input=>{
      const url=String(input);
      if(url==='https://api.line.me/oauth2/v2.1/token')return Response.json({access_token:'synthetic-access',id_token:'synthetic-id'});
      if(url==='https://api.line.me/oauth2/v2.1/verify')return Response.json({iss:'https://access.line.me',aud:env.LINE_CLIENT_ID,nonce:auth.searchParams.get('nonce'),exp:timestamp+300,iat:timestamp,sub:subject,name:'Synthetic Test'});
      throw new Error('Unexpected outbound request');
    };
    return onRequest({env,request:new Request('https://chatgun.pages.dev/api/auth/oauth/line/callback?state='+encodeURIComponent(state)+'&code=synthetic-code',{headers:{cookie:'__Host-cg_oauth='+encodeURIComponent(state)}})});
  }
  try {
    const refused=await finish(await start(),'unknown-public-subject');
    assert.match(refused.headers.get('location'),/auth_error=registration_closed/);
    assert.equal(db.database.prepare('SELECT count(*) n FROM users').get().n,0);
    assert.equal(db.database.prepare('SELECT count(*) n FROM identities').get().n,0);
    assert.equal(db.database.prepare('SELECT count(*) n FROM sessions').get().n,0);
    db.database.prepare("INSERT INTO users(id,display_name,status,created_at,updated_at) VALUES ('existing','Synthetic Existing','active',?,?)").run(timestamp,timestamp);
    db.database.prepare("INSERT INTO identities(provider,subject,user_id,email_verified,created_at,last_login_at) VALUES ('line','known-subject','existing',0,?,?)").run(timestamp,timestamp);
    const known=await finish(await start(),'known-subject');
    assert.equal(known.status,303);assert.equal(known.headers.get('location'),'/account.html');
    assert.ok(cookieValue(known,'__Host-cg_session'));
    const code='A'.repeat(43);
    await db.prepare("INSERT INTO beta_invitations(id,token_hash,label,max_uses,expires_at,created_at) VALUES ('test-invite',?,'synthetic',1,?,?)").bind(await sha256(code),timestamp+3600,timestamp).run();
    const invited=await finish(await start(code),'invited-subject');
    assert.equal(invited.status,303);assert.equal(invited.headers.get('location'),'/account.html');
    assert.equal(db.database.prepare("SELECT count(*) n FROM beta_enrollments WHERE status='pending_age'").get().n,1);
    assert.equal(db.database.prepare('SELECT count(*) n FROM users').get().n,2);
  } finally { globalThis.fetch=originalFetch; db.close(); }
});
