import { cpSync, mkdirSync, readdirSync, copyFileSync, existsSync, writeFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { approvedOwnerPilot } from './lib/owner-pilot-release.mjs';
import { approvedPublicAccount, PUBLIC_ACCOUNT_POLICY_DIR } from './lib/public-account-release.mjs';
import { approvedPublicSocial, PUBLIC_SOCIAL_POLICY_DIR } from './lib/public-social-release.mjs';
import { approvedPublicGallery, PUBLIC_GALLERY_POLICY_DIR } from './lib/public-gallery-release.mjs';
import { approvedPostReviewGallery, POST_REVIEW_GALLERY_POLICY_DIR } from './lib/post-review-gallery-release.mjs';
// An explicit public asset boundary: never publish repository/test/session/backup files.
const output = resolve(process.env.CHATGUN_BUILD_DIR || "dist");
if (output === resolve(".") || output === "/") throw new Error("Refusing workspace output");
if (existsSync(output) && readdirSync(output).length) {
  if (!existsSync(resolve(output,".chatgun-public-build"))) throw new Error("Use an empty build output directory");
  rmSync(output,{recursive:true});
}
mkdirSync(output, { recursive: true, mode: 0o700 });
writeFileSync(resolve(output,".chatgun-public-build"),"generated-public-assets\n");
for (const file of readdirSync(".", { withFileTypes: true })) {
  if (file.isFile() && !file.name.startsWith('playwright.') && (/\.(html|css|js|svg|ico|png|webp)$/u.test(file.name) || ["_headers", "_redirects", "_routes.json"].includes(file.name))) copyFileSync(file.name, resolve(output, file.name));
}
for (const directory of ["app", "assets"]) cpSync(directory, resolve(output, directory), { recursive: true, filter: source => !/(?:^|\/)(?:assets\/demo|app\/(?:demo-(?:network|gallery|bootstrap)|retire-demo)\.js)(?:\/|$)/u.test(source) });
// Explicit, static-only public release mode for an exhausted/unavailable Functions API.
// It never enables a real account, seeds a profile, or invents an API response.
const releaseMode=process.env.CHATGUN_RELEASE_MODE||'default';
if(!['default','closed-prelaunch','controlled-beta','public-21plus-account','public-21plus-social-core','public-21plus-profile-gallery','public-21plus-profile-gallery-post-review'].includes(releaseMode))throw Error('Unknown ChatGun release mode');
const policyRelease=releaseMode==='controlled-beta'?approvedOwnerPilot():releaseMode==='public-21plus-account'?approvedPublicAccount():releaseMode==='public-21plus-social-core'?approvedPublicSocial():releaseMode==='public-21plus-profile-gallery'?approvedPublicGallery():releaseMode==='public-21plus-profile-gallery-post-review'?approvedPostReviewGallery():null;
if(['public-21plus-account','public-21plus-social-core','public-21plus-profile-gallery','public-21plus-profile-gallery-post-review'].includes(releaseMode)){
  for(const page of Object.keys(policyRelease.files)){
    copyFileSync(resolve(releaseMode==='public-21plus-profile-gallery-post-review'?POST_REVIEW_GALLERY_POLICY_DIR:releaseMode==='public-21plus-profile-gallery'?PUBLIC_GALLERY_POLICY_DIR:releaseMode==='public-21plus-social-core'?PUBLIC_SOCIAL_POLICY_DIR:PUBLIC_ACCOUNT_POLICY_DIR,'policies',page),resolve(output,page));
  }
}
const staticPrelaunch=releaseMode==='closed-prelaunch';
if(staticPrelaunch){
  const file=resolve(output,'app/index.html'),html=readFileSync(file,'utf8');
  if(!html.includes('<body>'))throw Error('Static prelaunch marker insertion failed');
  writeFileSync(file,html.replace('<body>','<body data-static-prelaunch="true" data-prelaunch="true">')
    .replace('<section id="disabled-view" class="empty" hidden>','<section id="disabled-view" class="empty">')
    .replace('aria-busy="true"','aria-busy="false"')
    .replace('กำลังโหลด ChatGun…',''));
  // Real OAuth/registration are disabled in a closed release. Never leave
  // clickable provider buttons pointing into a known-unavailable API.
  for(const page of ['signup.html','account.html','acceptance.html']){
    const destination=resolve(output,page);
    if(existsSync(destination))copyFileSync('canary-notice.html',destination);
  }
}
if ((process.env.CF_PAGES_BRANCH === "main" || process.env.CHATGUN_CANARY_BUILD === "true") && !policyRelease) {
  for (const page of ["privacy.html","terms.html","data-deletion.html","beta-notice.html"]) copyFileSync("canary-notice.html",resolve(output,page));
}
const commit=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
const files=[];
function versionAssets(directory,prefix=''){
  for(const entry of readdirSync(directory,{withFileTypes:true})){
    const path=resolve(directory,entry.name),relative=prefix+entry.name;
    if(entry.isDirectory()){versionAssets(path,relative+'/');continue;}
    if(/\.(?:html|js)$/u.test(relative)){
      let source=readFileSync(path,'utf8');
      if(relative.endsWith('.html'))source=source.replace(/(src|href)=(["'])((?:\/(?!\/)|\.\/|\.\.\/)[^"'?#]+\.(?:js|css))\2/gu,(_,attribute,quote,url)=>`${attribute}=${quote}${url}?v=${commit}${quote}`);
      else source=source.replace(/(from\s*["'])(\.{1,2}\/[^"'?#]+\.js)(["'])/gu,(_,before,url,after)=>`${before}${url}?v=${commit}${after}`);
      writeFileSync(path,source);
    }
    if(/\.(?:html|js|css)$/u.test(relative))files.push({path:relative,sha256:createHash('sha256').update(readFileSync(path)).digest('hex')});
  }
}
versionAssets(output);
if(['public-21plus-profile-gallery','public-21plus-profile-gallery-post-review'].includes(releaseMode)){
  // Publication guard: previous personal contact must not survive in any
  // current public asset. The accurate controller identity remains only in
  // the reviewed Privacy Policy, which is available before data collection.
  for(const asset of files){
    const content=readFileSync(resolve(output,asset.path),'utf8');
    if(content.toLowerCase().includes('natttano@outlook.com'))throw Error('Old personal contact found in '+asset.path);
    if(asset.path!=='privacy.html'&&content.includes('เทพกร ทาโน'))throw Error('Controller identity outside Privacy Policy: '+asset.path);
  }
  const privacy=readFileSync(resolve(output,'privacy.html'),'utf8');
  if(!privacy.includes('mailto:chatgun.social@gmail.com'))throw Error('Current public contact is missing');
  for(const name of Object.keys(policyRelease.files)){
    if(!readFileSync(resolve(output,name),'utf8').includes('name="robots" content="noindex, nofollow"'))throw Error('Legal page noindex missing '+name);
  }
}
const manifest=JSON.stringify({commit,files},null,2)+'\n';writeFileSync(resolve(output,'release-assets.json'),manifest);
writeFileSync(resolve(output,"release.json"),JSON.stringify({commit,requiredD1MigrationNumber:21,fictionalDemoEnabled:false,staticPrelaunch,releaseMode,...(policyRelease?{policyVersions:policyRelease.versions}:{}),assetsManifestSha256:createHash('sha256').update(manifest).digest('hex')})+"\n");
console.log(`Public asset package: ${output}`);
