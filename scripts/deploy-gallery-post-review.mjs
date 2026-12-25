// Explicit one-time Production post-review Gallery runner. Requires a scoped Pages token,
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
import { approvedPostReviewGallery } from './lib/post-review-gallery-release.mjs';

const SHA=process.env.EXPECTED_CANDIDATE_SHA;
const OLD_SHA='d4e94e030a09a9343f5f1bad9ea4d5606f0ff58a';
const OLD_DEPLOYMENT='c91aa30f-64e1-438f-8322-5eb36ab60e6b';
const ACCOUNT='23017b53386fb67fc62a52cdd017454c';
const PROJECT='chatgun';
const REPO='Nattano-CDS/chatgun';
const check=(ok,label)=>assert.ok(ok,label);
const readJson=path=>JSON.parse(readFileSync(path,'utf8'));
check(process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_REPOSITORY===REPO,'One-time authorized GitHub Actions only');
check(process.env.GITHUB_REF==='refs/heads/codex/prod-gallery-post-review-once-20261225','Wrong release branch');
check(process.env.CHATGUN_SOCIAL_RELEASE_CONFIRM==='deploy-approved-gallery-post-review','Explicit 21+ public signup deployment confirmation required');
check(/^[a-f0-9]{40}$/.test(SHA||'')&&execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()===SHA,'Wrong tested checkout');
check(process.env.CLOUDFLARE_API_TOKEN&&process.env.GH_TOKEN,'Missing scoped credentials');
const oldApproval=approvedPublicGallery(),approval=approvedPostReviewGallery();
const release=readJson('dist/release.json');
check(release.commit===SHA&&release.requiredD1MigrationNumber===21&&release.releaseMode==='public-21plus-profile-gallery-post-review'&&equal(release.policyVersions,approval.versions),'Wrong approved release artifact');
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
check(baseline(before),'Production changed from known gallery rollback baseline');
const sameConfig=(p,expected=before)=>{
 check(configDiff(expected,p).length===0,'Effective Production configuration drift');
 check(equal(before.source?.config,p.source?.config),'Git integration drift');
 check(equal(before.deployment_configs?.preview,p.deployment_configs?.preview),'Preview config drift');
};
const vars=productionConfiguration(before).env_vars;
for(const [key,value] of Object.entries({PUBLIC_21_PLUS_GALLERY_APPROVED:'true',PUBLIC_PROFILE_GALLERY_ENABLED:'true',NEW_ACCOUNT_REGISTRATION_ENABLED:'true',OAUTH_ENABLED_PROVIDERS:'line,google',TERMS_VERSION:oldApproval.versions.terms,PRIVACY_VERSION:oldApproval.versions.privacy,MEDIA_UPLOAD_ENABLED:'false',MEDIA_QUARANTINE_ENABLED:'true'}))check(vars[key]?.value===value,'Current approved Production baseline mismatch '+key);
const entry=(items,name)=>Array.isArray(items)?items.find(x=>x.binding===name):items?.[name];
const prod=productionConfiguration(before),db=entry(prod.d1_databases,'DB'),media=entry(prod.r2_buckets,'MEDIA');
check((db?.id||db?.database_id)==='9738a051-d914-42d0-8e7b-8098ef2b959d','Wrong Production D1');
check((media?.name||media?.bucket_name)==='chatgun-media-production','Wrong Production R2');
for(const key of ['production_deployment_enabled','production_deployments_enabled'])check(before.source?.config?.[key]!==true,'Automatic Production deployments enabled');
const patch=Object.fromEntries(Object.entries({TERMS_VERSION:approval.versions.terms,PRIVACY_VERSION:approval.versions.privacy,PUBLIC_21_PLUS_GALLERY_POST_REVIEW_APPROVED:'true'}).map(([key,value])=>[key,{type:'plain_text',value}]));
const oldPatch=Object.fromEntries(Object.keys(patch).map(k=>[k,vars[k]||null]));
for(const [key,val] of Object.entries(oldPatch))check(val===null||val.type==='plain_text','Unexpected secret/type '+key);
const expected=structuredClone(before);
Object.assign(expected.deployment_configs.production.env_vars,patch);
const apply=env_vars=>api('','PATCH',{deployment_configs:{production:{env_vars}}});
const oldRelease=await live('/release.json');
check(oldRelease.commit===OLD_SHA&&oldRelease.releaseMode==='public-21plus-profile-gallery'&&oldRelease.requiredD1MigrationNumber===21&&equal(oldRelease.policyVersions,oldApproval.versions),'Public gallery baseline changed');
const oldAuth=await live('/api/auth/config'),oldSocial=await live('/api/social/config');
check(oldAuth.oauthLoginEnabled===true&&equal(oldAuth.oauthProviders,['line','google'])&&oldAuth.newAccountRegistrationEnabled===true&&oldAuth.publicAgeDeclarationRequired===true,'Wrong active admission baseline');
check(oldSocial.profileGalleryEnabled===true&&oldSocial.publicSocialCore===true&&oldSocial.messagingEnabled===true&&oldSocial.mediaUploadEnabled===false&&oldSocial.demoModeEnabled===false,'Wrong active gallery baseline');
const app=readFileSync('dist/app/index.html','utf8'),social=readFileSync('dist/app/social.js','utf8');
check(!app.includes('retired-demo')&&!social.includes('offerDemoRetirement')&&!social.includes('retire-demo.js'),'Retired banner still present in built app');
check(app.includes('id="location-banner" class="location-banner" hidden')&&app.includes('id="hide-discovery"')&&app.includes('id="location-resume"')&&social.includes('$("#location-banner").hidden=!state.profile||acknowledged'),'Location banner visibility or privacy controls absent');
check(app.includes('id="cg-profile-gallery"')&&app.includes('id="cg-profile-menu"'),'Gallery UI unexpectedly missing');
const staged=prepareStage('dist','functions',SHA,{projectName:PROJECT,branch:'main',profile:'chatgun',wranglerVersion:'4.156.0'});
async function awaitLive(sha,id){
 let last='waiting for canonical release';
 for(let i=0;i<30;i++){
  try{const p=await api();if(deploymentSourceSha(p)===sha&&(!id||p.canonical_deployment?.id===id)){const r=await live('/release.json');if(r.commit===sha)return {p,r};}}catch(e){last=e.message;}
  await delay(5000);
 }
 throw Error('Canonical/public verification timed out: '+last);
}
async function liveAsset(path){
 const r=await fetch('https://chatgun.social'+path+'?release_check='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(20000)});
 check(r.ok,'Live asset unavailable '+path);return r.text();
}
let attempted=false,configAttempted=false;
try{
 const latest=await api();check(baseline(latest),'Baseline changed before deployment');sameConfig(latest);
 configAttempted=true;await apply(patch);const configured=await api();sameConfig(configured,expected);check(baseline(configured),'Unexpected deployment during config change');
 const childEnv={...process.env,CLOUDFLARE_ACCOUNT_ID:ACCOUNT,WRANGLER_SEND_METRICS:'false',CI:'true'};delete childEnv.GH_TOKEN;
 attempted=true;
 execFileSync('npx',['--yes','wrangler@4.156.0','pages','deploy','dist','--project-name',PROJECT,'--branch','main','--commit-hash',SHA,'--commit-dirty=true'],{cwd:staged.stage,env:childEnv,stdio:'inherit',timeout:450000});
 const {p,r}=await awaitLive(SHA);sameConfig(p,expected);
 check(r.assetsManifestSha256===release.assetsManifestSha256&&equal(r.policyVersions,approval.versions)&&r.requiredD1MigrationNumber===oldRelease.requiredD1MigrationNumber&&r.releaseMode===release.releaseMode,'Live release manifest or policy mismatch');
 check(equal(await live('/api/auth/config'),oldAuth)&&equal(await live('/api/social/config'),{...oldSocial,profileGalleryImmediatePublication:true}),'Unexpected live capability configuration');
 const html=await liveAsset('/app/'),js=await liveAsset('/app/social.js');
 check(!html.includes('retired-demo')&&!js.includes('offerDemoRetirement')&&!js.includes('retire-demo.js'),'Retired Demo banner still present');
 check(html.includes('id="location-banner" class="location-banner" hidden')&&html.includes('id="hide-discovery"')&&html.includes('id="location-resume"')&&js.includes('$("#location-banner").hidden=!state.profile||acknowledged'),'Live location banner visibility or privacy controls absent');
 check(html.includes('id="cg-profile-gallery"')&&html.includes('id="cg-profile-menu"')&&html.includes('id="cg-profile-upload-dialog"'),'Live gallery UI missing');
 const profileUi=await liveAsset('/app/public-profile.js');
 check(profileUi.includes('รูปใหม่เผยแพร่ทันทีและตรวจสอบภายหลัง')&&js.includes('immediate-v3'),'Immediate publication notice/header absent');
 for(const [file,kind] of [['privacy','privacy'],['terms','terms'],['beta-notice','beta'],['data-deletion','deletion']]){
   const body=await liveAsset('/'+file+'.html');
   check(body.includes('data-policy-version="'+approval.versions[kind]+'"')&&body.includes('name="robots" content="noindex, nofollow"'),'Wrong revised policy '+file);
   if(file==='privacy')check(body.includes('mailto:chatgun.social@gmail.com'),'Public contact mismatch');
 }
 for(const path of ['discovery','messages','profile','public-gallery','moderation/manual-retention']){
  const res=await fetch('https://chatgun.social/api/social/'+path,{cache:'no-store',signal:AbortSignal.timeout(20000),redirect:'manual'});
  check([302,401,403].includes(res.status),'Anonymous protected route not denied '+path);
 }
 console.log('SUCCESS: approved opt-in post-review Gallery on ChatGun Production '+SHA+' deployment '+p.canonical_deployment.id+'; legacy pending photos remain held; no storage binding or paid plan changes.');
}catch(error){
 console.error('Post-review gallery release failed: '+error.message);
 if(configAttempted||attempted)try{
  let p=await api();const current=productionConfiguration(p).env_vars,permitted=structuredClone(before);
  for(const [key,target] of Object.entries(patch)){
   const value=current[key];check(equal(value,vars[key])||equal(value,target),'Concurrent variable change '+key);
   if(value===undefined)delete permitted.deployment_configs.production.env_vars[key];else permitted.deployment_configs.production.env_vars[key]=value;
  }
  sameConfig(p,permitted);
  if(configDiff(before,p).length)await apply(oldPatch);
  p=await api();sameConfig(p);
  if(attempted&&baseline(p)){for(let i=0;i<12;i++){await delay(5000);p=await api();if(!baseline(p))break;}}
  if(deploymentSourceSha(p)===SHA&&p.canonical_deployment?.id!==OLD_DEPLOYMENT){await api('/deployments/'+OLD_DEPLOYMENT+'/rollback','POST');await awaitLive(OLD_SHA,OLD_DEPLOYMENT);}
  else check(baseline(p),'Unexpected canonical release; did not overwrite it');
  sameConfig(await api());
  check(equal(await live('/api/auth/config'),oldAuth)&&equal(await live('/api/social/config'),oldSocial),'Rollback feature checks failed');
  console.error('ROLLBACK VERIFIED: prior approved Gallery Production release.');
 }catch(e){console.error('MANUAL REVIEW REQUIRED: '+e.message);}
 process.exitCode=1;
}finally{rmSync(staged.stage,{recursive:true,force:true});}
