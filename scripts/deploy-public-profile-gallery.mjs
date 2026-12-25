// Explicit one-time Production Gallery runner. Requires a scoped Pages token,
// GitHub Actions token, exact-source CI results and reviewed legal artifact.
// It does not create credentials, provision services, change billing, run D1
// mutations, or touch any project/Preview other than ChatGun Prod.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync,rmSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual as equal } from 'node:util';
import { prepareStage, configDiff, preservationChecks, productionConfiguration, deploymentSourceSha } from './pages-isolated-release.mjs';
import { approvedPublicGallery } from './lib/public-gallery-release.mjs';

const SHA=process.env.EXPECTED_CANDIDATE_SHA;
const OLD_SHA='8ca130a4825d114fccfddf7920286159d2d27c3e';
const OLD_DEPLOYMENT='cdd3c300-c666-4361-a0ea-b33d08216411';
const ACCOUNT='23017b53386fb67fc62a52cdd017454c';
const PROJECT='chatgun';
const REPO='Nattano-CDS/chatgun';
const check=(ok,label)=>assert.ok(ok,label);
const readJson=path=>JSON.parse(readFileSync(path,'utf8'));
check(process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_REPOSITORY===REPO,'One-time authorized GitHub Actions only');
check(process.env.GITHUB_REF==='refs/heads/codex/prod-gallery-once-20261225','Wrong release branch');
check(process.env.CHATGUN_SOCIAL_RELEASE_CONFIRM==='deploy-approved-public-profile-gallery-21plus','Explicit 21+ public signup deployment confirmation required');
check(/^[a-f0-9]{40}$/.test(SHA||'')&&execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()===SHA,'Wrong tested checkout');
check(process.env.CLOUDFLARE_API_TOKEN&&process.env.GH_TOKEN,'Missing scoped credentials');
const approval=approvedPublicGallery();
const release=readJson('dist/release.json');
check(release.commit===SHA&&release.requiredD1MigrationNumber===21&&release.releaseMode==='public-21plus-profile-gallery'&&equal(release.policyVersions,approval.versions),'Wrong approved release artifact');
const ciIds=JSON.parse(process.env.EXACT_CI_RUN_IDS||'[]');
check(Array.isArray(ciIds)&&ciIds.length===5&&new Set(ciIds).size===5&&ciIds.every(Number.isSafeInteger),'Five distinct exact-source CI run IDs required');
const requiredCI=new Set(['Dependency review','CodeQL security analysis','ChatGun master isolated multi-browser E2E (no deployment)','Local security and browser regression (no deployment)','Phase 8 WebKit isolated regression (no deployment)']);
for(const id of ciIds){
 const r=await fetch('https://api.github.com/repos/'+REPO+'/actions/runs/'+id,{headers:{authorization:'Bearer '+process.env.GH_TOKEN,accept:'application/vnd.github+json'},signal:AbortSignal.timeout(30000)});
 check(r.ok,'CI verification unavailable '+id);
 const j=await r.json();check(j.head_sha===SHA&&j.status==='completed'&&j.conclusion==='success'&&requiredCI.delete(j.name),'CI gate not met '+id);
}
check(requiredCI.size===0,'Missing required CI');
console.log('PASS: exact source CI and reviewed policy receipt');

const cfBase='https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+'/pages/projects/'+PROJECT;
async function api(suffix='',method='GET',body){
 const r=await fetch(cfBase+suffix,{method,headers:{authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN,'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(30000)});
 const j=await r.json().catch(()=>null);
 if(!r.ok||!j?.success)throw Error('Cloudflare '+method+' rejected: HTTP '+r.status+' codes '+(j?.errors?.map(e=>e.code).join(',')||'unknown'));
 return j.result;
}
async function live(path){
 const r=await fetch('https://chatgun.social'+path+'?release_check='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(20000)});
 check(r.ok,'Live health check failed '+path+' '+r.status);return r.json();
}
const before=await api();
const baseline=p=>p.name===PROJECT&&p.production_branch==='main'&&deploymentSourceSha(p)===OLD_SHA&&p.canonical_deployment?.id===OLD_DEPLOYMENT;
check(baseline(before),'Production changed from known rollback baseline');
const second=await api();
check(baseline(second)&&configDiff(before,second).length===0,'Baseline drift');
const prod=productionConfiguration(before),vars=prod.env_vars;
const baseFingerprint=readJson('docs/production-readiness/phase6/production-owner-pilot-fingerprint.json');
const contract=readJson('docs/production-readiness/phase8/production-config-contract.json');
const accountOverrides={OAUTH_ENABLED_PROVIDERS:'line,google',BETA_INVITATION_REGISTRATION_ENABLED:'false',BETA_ENROLLMENT_REQUIRED:'false',ADULT_NOTICE_VERSION:approval.versions.adultNotice,TERMS_VERSION:'terms-public-social-v1',PRIVACY_VERSION:'privacy-public-social-v1'};
const socialOverrides={NEW_ACCOUNT_REGISTRATION_ENABLED:'true',PUBLIC_DISCOVERY_ENABLED:'true',FRIEND_REQUESTS_ENABLED:'true',MESSAGING_ENABLED:'true',PRESENCE_ENABLED:'true',ACCOUNT_MODERATION_ENABLED:'true'};
const currentFP=structuredClone(baseFingerprint);
for(const [key,val] of Object.entries({...accountOverrides,...socialOverrides})){
 if(Object.hasOwn(currentFP.mustPreserve,key))currentFP.mustPreserve[key]=val;
 if(Object.hasOwn(currentFP.mustRemainDisabled,key))currentFP.mustRemainDisabled[key]=val;
}
check(preservationChecks(before,currentFP).failed.length===0,'Current approved social core preservation failed');
for(const [key,val] of Object.entries({...contract.plainVariables,OAUTH_ENABLED_PROVIDERS:'line,google',...socialOverrides}))check(vars[key]?.type==='plain_text'&&vars[key].value===val,'Current Production contract mismatch '+key);
for(const key of [...contract.requiredEncryptedBindingNames,'GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','LINE_CLIENT_ID','LINE_CLIENT_SECRET','RATE_LIMIT_PEPPER','TURNSTILE_SECRET_KEY','TURNSTILE_SITE_KEY'])check(vars[key]?.type==='secret_text','Missing encrypted binding '+key);
for(const [key,value] of Object.entries({PUBLIC_21_PLUS_DECLARATION_ENABLED:'true',PUBLIC_21_PLUS_SOCIAL_APPROVED:'true',PUBLIC_21_PLUS_REGISTRATION_APPROVED:'true',MANUAL_RETENTION_ENABLED:'true',FACEBOOK_EMAIL_ENABLED:'false',LINE_EMAIL_ENABLED:'false'}))check(vars[key]?.value===value,'Current live baseline flag mismatch '+key);
const entry=(items,name)=>Array.isArray(items)?items.find(x=>x.binding===name):items?.[name];
const db=entry(prod.d1_databases,'DB'),media=entry(prod.r2_buckets,'MEDIA');
check((db?.id||db?.database_id)==='9738a051-d914-42d0-8e7b-8098ef2b959d','Wrong Production D1');
check((media?.name||media?.bucket_name)==='chatgun-media-production','Wrong Production R2');
for(const key of ['production_deployment_enabled','production_deployments_enabled'])check(before.source?.config?.[key]!==true,'Automatic Production deployments enabled');
const {adultNotice,terms,privacy,beta,deletion}=approval.versions;
check(vars.MEDIA_UPLOAD_ENABLED?.value==='false'&&vars.MEDIA_QUARANTINE_ENABLED?.value==='true','Unsafe media baseline');
const stageSettings={TERMS_VERSION:terms,PRIVACY_VERSION:privacy,PUBLIC_21_PLUS_GALLERY_APPROVED:'true',PUBLIC_PROFILE_GALLERY_ENABLED:'true'};
const patch=Object.fromEntries(Object.entries(stageSettings).map(([k,value])=>[k,{type:'plain_text',value}]));
const oldPatch=Object.fromEntries(Object.keys(patch).map(k=>[k,vars[k]||null]));
for(const [key,val] of Object.entries(oldPatch))check(val===null||val.type==='plain_text','Unexpected secret/type '+key);
const expected=structuredClone(before);
Object.assign(expected.deployment_configs.production.env_vars,patch);
const nextFP=structuredClone(currentFP);
for(const [key,value] of Object.entries(stageSettings)){
 if(Object.hasOwn(nextFP.mustPreserve,key)) nextFP.mustPreserve[key]=value;
 if(Object.hasOwn(nextFP.mustRemainDisabled,key)) nextFP.mustRemainDisabled[key]=value;
}
check(preservationChecks(expected,nextFP).failed.length===0,'Proposed social fingerprint mismatch');
function sameConfig(p,base,fp){
 check(configDiff(base,p).length===0,'Effective Production configuration drift');
 check(preservationChecks(p,fp).failed.length===0,'Production preservation failed');
 check(equal(before.source?.config,p.source?.config),'Git integration drift');
 check(equal(before.deployment_configs?.preview,p.deployment_configs?.preview),'Preview config drift');
}
const apply=env_vars=>api('','PATCH',{deployment_configs:{production:{env_vars}}});
function authGate(a,open=false){
 check(a.oauthLoginEnabled===true&&equal(a.oauthProviders,['line','google']),'Unexpected provider allowlist');
 check(a.newAccountRegistrationEnabled===open&&a.publicAgeDeclarationRequired===open&&a.invitationOnlyRegistrationEnabled===false,'Registration or 21+ declaration gate incorrect');
 check(a.emailOtpEnabled===false&&a.mobileOtpEnabled===false&&a.safety?.minorRegistrationEnabled===false,'OTP or minor admission unexpectedly enabled');
}
const disabled=['mediaUploadEnabled','ratingsEnabled','identityVerificationEnabled','sensitiveContentEnabled','demoModeEnabled','gameEnabled'];
const enabled=['socialAppEnabled','adultOnboardingEnabled','publicDiscoveryEnabled','friendRequestsEnabled','messagingEnabled','onlineStatusEnabled','moderationToolsEnabled','adminAccessStandaloneEnabled','accountModerationEnabled'];
function socialCore(s,gallery=false){check((s.profileGalleryEnabled===true)===gallery,'Gallery capability mismatch');check(s.publicSocialCore===true&&!s.publicAccountOnly&&s.adultNoticeVersion===adultNotice,'Social core runtime gate not active');for(const key of enabled)check(s[key]===true,'Core capability unavailable '+key);for(const key of disabled)check(s[key]===false,'Restricted capability open '+key);}
const oldRelease=await live('/release.json');
check(oldRelease.commit===OLD_SHA&&oldRelease.releaseMode==='public-21plus-social-core'&&oldRelease.requiredD1MigrationNumber===21,'Public rollback baseline changed');
authGate(await live('/api/auth/config'),true);socialCore(await live('/api/social/config'));
const staged=prepareStage('dist','functions',SHA,{projectName:PROJECT,branch:'main',profile:'chatgun',wranglerVersion:'4.156.0'});
async function awaitLive(sha,id){
 let last='waiting for canonical release';
 for(let i=0;i<30;i++){
  try{const p=await api();if(deploymentSourceSha(p)===sha&&(!id||p.canonical_deployment?.id===id)){const r=await live('/release.json');if(r.commit===sha)return {p,r};}}catch(e){last=e.message;}
  await delay(5000);
 }
 throw Error('Canonical/public release verification timed out: '+last);
}
let attempted=false,configAttempted=false;
try{
 const latest=await api();check(baseline(latest)&&configDiff(before,latest).length===0,'Baseline changed before deployment');
 configAttempted=true;await apply(patch);
 const configured=await api();sameConfig(configured,expected,nextFP);check(baseline(configured),'Unexpected deployment during config change');
 authGate(await live('/api/auth/config'),true);
 const childEnv={...process.env,CLOUDFLARE_ACCOUNT_ID:ACCOUNT,WRANGLER_SEND_METRICS:'false',CI:'true'};delete childEnv.GH_TOKEN;
 attempted=true;execFileSync('npx',['--yes','wrangler@4.156.0','pages','deploy','dist','--project-name',PROJECT,'--branch','main','--commit-hash',SHA,'--commit-dirty=true'],{cwd:staged.stage,env:childEnv,stdio:'inherit',timeout:450000});
 const {p,r}=await awaitLive(SHA);sameConfig(p,expected,nextFP);
 check(r.releaseMode===release.releaseMode&&r.requiredD1MigrationNumber===21&&r.assetsManifestSha256===release.assetsManifestSha256&&equal(r.policyVersions,approval.versions),'Live release manifest mismatch');
 authGate(await live('/api/auth/config'),true);socialCore(await live('/api/social/config'),true);
 const appRes=await fetch('https://chatgun.social/app/?release_check='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(20000)});
 const appHtml=await appRes.text();check(appRes.ok&&appHtml.includes('id="cg-profile-gallery"')&&appHtml.includes('id="cg-profile-menu"')&&appHtml.includes('id="cg-profile-upload-dialog"'),'Live profile markup missing');
 const signupRes=await fetch('https://chatgun.social/signup.html?stage2_check='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(20000)});
 const signupHtml=await signupRes.text();
 check(signupRes.ok&&signupHtml.includes('id="adult-declaration"')&&signupHtml.includes('อายุ 21 ปีบริบูรณ์ขึ้นไป'),'Live 21+ signup control missing');
 const acceptRes=await fetch('https://chatgun.social/acceptance?stage2_check='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(20000),redirect:'manual'});
 // Acceptance may redirect unauthenticated requests; the signed-in UI is
 // verified in exact-source browser CI, not by impersonating a member here.
 check([200,302,303].includes(acceptRes.status),'Acceptance not reachable');
 for(const [file,version] of [['beta-notice',beta],['terms',terms],['privacy',privacy],['data-deletion',deletion]]){
  const res=await fetch('https://chatgun.social/'+file+'?stage2_check='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(20000)});
  const body=await res.text();
  check(res.ok&&body.includes('data-policy-version="'+version+'"'),'Live reviewed policy mismatch '+file);
  check(body.includes('name="robots" content="noindex, nofollow"')&&/noindex/i.test(res.headers.get('x-robots-tag')||''),'Legal page indexing restriction missing '+file);
  if(file==='privacy')check(body.includes('mailto:chatgun.social@gmail.com'),'Public contact mismatch');
  else check(body.includes('href="./privacy.html"')&&!body.includes('mailto:'),'Contact disclosure not consolidated '+file);
 }
 for(const path of ['discovery','messages','relationships','profile','moderation/manual-retention','public-gallery','public-gallery/media/not-a-photo']){
  const res=await fetch('https://chatgun.social/api/social/'+path,{cache:'no-store',signal:AbortSignal.timeout(20000),redirect:'manual'});
  check([302,401,403].includes(res.status),'Anonymous protected route not denied '+path+' '+res.status);
 }
 for(const path of ['gallery','chat-assets','ratings','verification','albums/access']){
  const res=await fetch('https://chatgun.social/api/social/'+path,{cache:'no-store',signal:AbortSignal.timeout(20000),redirect:'manual'});
  check(res.status===404,'Closed service route not denied '+path);
 }
 console.log('SUCCESS: approved public 21+ profile and gallery on Production '+SHA+' deployment '+p.canonical_deployment.id+'; LINE and Google only. Live member upload and manual moderator review require separate authenticated smoke test. No paid service or schema change.');
}catch(error){
 console.error('Gallery failed: '+error.message);
 if(configAttempted||attempted)try{
  let p=await api();const current=productionConfiguration(p).env_vars;
  const permitted=structuredClone(before);
  for(const [key,target] of Object.entries(patch)){
   const value=current[key];check(equal(value,vars[key])||equal(value,target),'Concurrent variable change '+key);
   if(value===undefined)delete permitted.deployment_configs.production.env_vars[key];else permitted.deployment_configs.production.env_vars[key]=value;
  }
  check(configDiff(permitted,p).length===0&&equal(before.source?.config,p.source?.config)&&equal(before.deployment_configs?.preview,p.deployment_configs?.preview),'Concurrent unrelated changes; manual review required');
  if(configDiff(before,p).length)await apply(oldPatch);
  p=await api();sameConfig(p,before,currentFP);
  if(attempted&&deploymentSourceSha(p)===OLD_SHA){
   for(let i=0;i<12;i++){await delay(5000);p=await api();if(deploymentSourceSha(p)!==OLD_SHA)break;}
  }
  if(deploymentSourceSha(p)===SHA&&p.canonical_deployment?.id!==OLD_DEPLOYMENT){await api('/deployments/'+OLD_DEPLOYMENT+'/rollback','POST');await awaitLive(OLD_SHA,OLD_DEPLOYMENT);}
  else check(baseline(p),'Unexpected canonical version; did not overwrite it');
  authGate(await live('/api/auth/config'),true);socialCore(await live('/api/social/config'));sameConfig(await api(),before,currentFP);
  console.error('ROLLBACK VERIFIED: prior approved social core release and public signup.');
 }catch(e){console.error('MANUAL REVIEW REQUIRED: '+e.message);}
 process.exitCode=1;
}finally{rmSync(staged.stage,{recursive:true,force:true});}
