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

test('approved gallery v2 isolates new JPEGs, requires current acceptance, holds for review and supports select/report/delete',async()=>{
 const {PUBLIC_GALLERY_VERSIONS,publicProfileGalleryEnabled}=await import('../functions/_lib/admission-screen.js');
 const {ONE_PIXEL_JPEG,ONE_PIXEL_PNG}=await import('./helpers/image.js');
 const db=new TestD1({throughMigration:'0021_eligibility_review_requests.sql'}),objects=new Map();
 let puts=0,gets=0;
 const MEDIA={async put(key,bytes,options){assert.equal(options.storageClass,'Standard');puts++;objects.set(key,bytes)},async get(key){gets++;return objects.has(key)?{body:objects.get(key)}:null},async delete(key){objects.delete(key)}};
 const env={...envFor(db),TERMS_VERSION:PUBLIC_GALLERY_VERSIONS.terms,PRIVACY_VERSION:PUBLIC_GALLERY_VERSIONS.privacy,PUBLIC_21_PLUS_GALLERY_APPROVED:'true',PUBLIC_PROFILE_GALLERY_ENABLED:'true',MEDIA_QUARANTINE_ENABLED:'true',MEDIA};
 const gallery='/api/social/public-gallery';
 const upload=(session,key,body=ONE_PIXEL_JPEG,extra={})=>{
  const headers={cookie:`__Host-cg_session=${session.token}; __Host-cg_csrf=${session.csrf}`,origin:'https://chatgun.pages.dev','x-csrf-token':session.csrf,'content-type':'image/jpeg','idempotency-key':key,...extra};
  return onRequest({env,request:new Request('https://chatgun.pages.dev'+gallery,{method:'POST',headers,body})});
 };
 try{
  assert.equal(publicSocialCoreMode(env),true);assert.equal(publicRegistrationEnabled(env),true);assert.equal(publicProfileGalleryEnabled(env),true);
  assert.equal(publicProfileGalleryEnabled({...env,MEDIA_QUARANTINE_ENABLED:'false'}),false);
  assert.equal(publicProfileGalleryEnabled({...env,MEDIA:undefined}),false);
  assert.equal(publicProfileGalleryEnabled({...env,PUBLIC_PROFILE_GALLERY_ENABLED:'false'}),false);
  assert.equal(publicSocialCoreMode({...env,PUBLIC_21_PLUS_GALLERY_APPROVED:'false'}),false);
  const a=await seed(db,env,'ga'),b=await seed(db,env,'gb'),old=await seed(db,envFor(db),'old-v1');
  const cfg=await (await call(env,path('config'))).json();assert.equal(cfg.profileGalleryEnabled,true);assert.equal(cfg.mediaUploadEnabled,false);
  assert.equal((await call(env,gallery,null)).status,401);assert.equal((await call(env,gallery,old)).status,403);
  assert.equal((await call(envFor(db),gallery,a)).status,404);
  for(const closed of ['gallery','chat-assets','albums/access','ratings','verification'])assert.equal((await call(env,path(closed),a)).status,404);
  assert.equal((await upload(a,'invalid-image-upload-1',ONE_PIXEL_PNG)).status,400);
  assert.equal((await upload(a,'invalid-image-upload-2',new Uint8Array(512*1024+1))).status,413);
  assert.equal((await upload(a,'invalid-csrf-upload-1',ONE_PIXEL_JPEG,{'x-csrf-token':'bad'})).status,403);
  const response=await upload(a,'public-gallery-upload-1');assert.equal(response.status,201,await response.clone().text());
  const {id}=await response.json();
  assert.equal(puts,1);
  const replay=await upload(a,'public-gallery-upload-1');assert.equal(replay.status,200);assert.equal((await replay.json()).id,id);assert.equal(puts,1);
  assert.equal((await call(env,gallery+'?user=ga',b)).status,404);
  const own=(await (await call(env,gallery,a)).json()).photos;assert.equal(own.length,1);assert.equal(own[0].review_status,'pending');
  assert.equal((await call(env,gallery+'/media/'+id,a)).status,404);assert.equal(gets,0);
  assert.equal((await call(env,gallery,a,{action:'select',id})).status,409);
  await db.prepare("UPDATE member_profiles SET discovery_visible=1,latitude=13.76,longitude=100.5,accuracy=5000,located_at=? WHERE user_id='ga'").bind(unixTime()).run();
  assert.equal((await (await call(env,gallery+'?user=ga',b)).json()).photos.length,0);
  await db.prepare("UPDATE media_safety_reviews SET status='released',category='general' WHERE media_id=?").bind(id).run();
  assert.equal((await (await call(env,gallery+'?user=ga',b)).json()).photos[0].id,id);
  const img=await call(env,gallery+'/media/'+id,b);assert.equal(img.status,200);assert.equal(img.headers.get('content-type'),'image/jpeg');assert.match(img.headers.get('cache-control'),/no-store/);
  assert.equal((await call(env,gallery,a,{action:'select',id})).status,200);
  assert.equal((await (await call(env,gallery,a)).json()).photos[0].selected,true);
  assert.equal((await call(env,gallery,b,{action:'delete',id})).status,404);
  assert.equal((await call(env,path('reports/media'),b,{mediaId:id,reason:'privacy',details:'Test report'})).status,201);
  // A blocked viewer cannot load metadata or image bytes even if the ID is known.
  assert.equal((await call(env,path('blocks'),a,{action:'block',target:'gb'})).status,200);
  assert.equal((await call(env,gallery+'?user=ga',b)).status,404);
  assert.equal((await call(env,gallery+'/media/'+id,b)).status,404);
  // Legacy portraits and media never become visible through this gallery.
  await db.prepare("INSERT INTO social_media(id,owner_user_id,object_key,purpose,content_type,byte_size,created_at) VALUES('legacy','ga','gallery/old','gallery','image/jpeg',1,?)").bind(unixTime()).run();
  await db.prepare("INSERT INTO profile_photos(media_id,owner_user_id,caption,visibility,created_at) VALUES('legacy','ga','','public',?)").bind(unixTime()).run();
  await db.prepare("INSERT INTO media_safety_reviews(media_id,status,category,source,created_at) VALUES('legacy','released','general','manual',?)").bind(unixTime()).run();
  assert.deepEqual((await (await call(env,gallery,a)).json()).photos.map(x=>x.id),[id]);
  assert.equal((await call(env,gallery+'/media/legacy',a)).status,404);
  const objectKey=(await db.prepare("SELECT object_key FROM social_media WHERE id=?").bind(id).first()).object_key;
  assert.equal((await call(env,gallery,a,{action:'delete',id})).status,200);
  assert.equal((await (await call(env,gallery,a)).json()).photos.length,0);
  assert.equal((await call(env,gallery+'/media/'+id,a)).status,404);
  assert.equal((await db.prepare("SELECT selected_photo_id FROM member_profiles WHERE user_id='ga'").first()).selected_photo_id,null);
  assert.ok(await db.prepare("SELECT object_key FROM media_deletion_queue WHERE object_key=?").bind(objectKey).first());
  await db.prepare("UPDATE rate_limits SET count=2000 WHERE scope='public_gallery_storage_v1'").run();
  const exhausted=await upload(a,'public-gallery-upload-2');assert.equal(exhausted.status,429,await exhausted.clone().text());assert.equal(puts,1);
 }finally{db.close();}
});

test('approved gallery policy receipt pins the four exact reviewed documents',async()=>{
 const {approvedPublicGallery}=await import('../scripts/lib/public-gallery-release.mjs');
 const receipt=approvedPublicGallery();
 assert.equal(receipt.versions.terms,'terms-public-social-gallery-v2');
 assert.equal(Object.keys(receipt.files).length,4);
 const {readFileSync}=await import('node:fs');
 for(const name of Object.keys(receipt.files)){
  const body=readFileSync('docs/production-readiness/public-21plus-profile-gallery/policies/'+name,'utf8');
  assert.ok(body.includes('name="robots" content="noindex, nofollow"'));
  assert.ok(!body.includes('natttano@outlook.com'));
  if(name==='privacy.html')assert.ok(body.includes('mailto:chatgun.social@gmail.com'));
  else{assert.ok(!body.includes('mailto:'));assert.ok(body.includes('href="./privacy.html"'));}
 }
});

test('post-review gallery publishes only newly acknowledged uploads and quarantines reported pending media',async()=>{
 const {PUBLIC_GALLERY_POST_REVIEW_VERSIONS,publicGalleryPostReviewEnabled}=await import('../functions/_lib/admission-screen.js');
 const {ONE_PIXEL_JPEG}=await import('./helpers/image.js');
 const db=new TestD1({throughMigration:'0021_eligibility_review_requests.sql'}),objects=new Map();
 const MEDIA={async put(key,bytes){objects.set(key,bytes)},async get(key){return objects.has(key)?{body:objects.get(key)}:null},async delete(key){objects.delete(key)}};
 const env={...envFor(db),TERMS_VERSION:PUBLIC_GALLERY_POST_REVIEW_VERSIONS.terms,PRIVACY_VERSION:PUBLIC_GALLERY_POST_REVIEW_VERSIONS.privacy,
  PUBLIC_21_PLUS_GALLERY_APPROVED:'true',PUBLIC_21_PLUS_GALLERY_POST_REVIEW_APPROVED:'true',PUBLIC_PROFILE_GALLERY_ENABLED:'true',MEDIA_QUARANTINE_ENABLED:'true',MEDIA};
 const gallery='/api/social/public-gallery';
 const upload=(session,key,ack)=>onRequest({env,request:new Request('https://chatgun.pages.dev'+gallery,{method:'POST',headers:{
  cookie:`__Host-cg_session=${session.token}; __Host-cg_csrf=${session.csrf}`,origin:'https://chatgun.pages.dev','x-csrf-token':session.csrf,
  'content-type':'image/jpeg','idempotency-key':key,...(ack?{'x-chatgun-gallery-publication':'immediate-v3'}:{})},body:ONE_PIXEL_JPEG})});
 try{
  assert.equal(publicGalleryPostReviewEnabled(env),true);
  assert.equal(publicGalleryPostReviewEnabled({...env,PUBLIC_21_PLUS_GALLERY_POST_REVIEW_APPROVED:'false'}),false);
  const a=await seed(db,env,'post-a'),b=await seed(db,env,'post-b'),old=await seed(db,envFor(db),'post-old');
  assert.equal((await (await call(env,path('config'))).json()).profileGalleryImmediatePublication,true);
  assert.equal((await call(env,gallery,old)).status,403);
  const legacy=await upload(a,'pre-review-photo-0001',false);assert.equal(legacy.status,201);
  const legacyId=(await legacy.json()).id;
  const immediate=await upload(a,'post-review-photo-0002',true);assert.equal(immediate.status,201,await immediate.clone().text());
  const {id,displayable,reviewStatus}=await immediate.json();assert.equal(displayable,true);assert.equal(reviewStatus,'pending');
  assert.equal((await db.prepare("SELECT status FROM media_safety_reviews WHERE media_id=?").bind(id).first()).status,'pending');
  assert.match((await db.prepare("SELECT object_key FROM social_media WHERE id=?").bind(id).first()).object_key,/^public-profile-v1\/post-review\//);
  assert.equal((await call(env,gallery+'?user=post-a',b)).status,404);
  assert.equal((await call(env,gallery+'/media/'+id,null)).status,401);
  assert.equal((await call(env,gallery+'/media/'+legacyId,a)).status,404);
  assert.equal((await call(env,gallery+'/media/'+id,a)).status,200);
  await db.prepare("UPDATE member_profiles SET discovery_visible=1,latitude=13.76,longitude=100.5,accuracy=5000,located_at=? WHERE user_id='post-a'").bind(unixTime()).run();
  const visible=await (await call(env,gallery+'?user=post-a',b)).json();assert.deepEqual(visible.photos.map(p=>p.id),[id]);
  assert.equal(visible.photos[0].displayable,true);
  assert.equal((await call(env,gallery+'/media/'+id,b)).status,200);
  assert.equal((await call(env,gallery,a,{action:'select',id})).status,200);
  assert.equal((await call(env,gallery,a,{action:'select',id:legacyId})).status,409);
  assert.equal((await call(env,path('reports/media'),b,{mediaId:id,reason:'privacy',details:'Synthetic report'})).status,201);
  assert.equal((await call(env,gallery+'/media/'+id,b)).status,404);
  assert.equal((await (await call(env,gallery+'?user=post-a',b)).json()).photos.length,0);
  const own=(await (await call(env,gallery,a)).json()).photos;
  assert.equal(own.find(p=>p.id===id).displayable,false);
  assert.equal(own.find(p=>p.id===id).selected,false);
  await db.prepare("UPDATE media_safety_reviews SET status='rejected',category='prohibited' WHERE media_id=?").bind(id).run();
  assert.equal((await call(env,gallery+'/media/'+id,b)).status,404);
  await db.prepare("UPDATE media_safety_reviews SET status='released',category='general' WHERE media_id=?").bind(legacyId).run();
  assert.equal((await call(env,gallery+'/media/'+legacyId,b)).status,200);
  assert.equal((await call(env,path('blocks'),a,{action:'block',target:'post-b'})).status,200);
  assert.equal((await call(env,gallery+'/media/'+legacyId,b)).status,404);
 }finally{db.close();}
});
