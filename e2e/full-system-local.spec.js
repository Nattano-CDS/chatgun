// Real handlers: local SQLite/in-memory R2 or the explicitly scoped D1/R2 Preview.
// Neither fixture mode is genuine human OAuth UAT.
import{test,expect}from'@playwright/test';import{readFileSync,mkdirSync}from'node:fs';import{ONE_PIXEL_PNG}from'../test/helpers/image.js';
const cloudFile=process.env.CHATGUN_FULL_SYSTEM_BUNDLE,cloud=cloudFile?JSON.parse(readFileSync(cloudFile)):null;
const origin=cloud?.origin||'https://localhost:8797',dir=process.env.CHATGUN_FULL_SYSTEM_SCREEN_DIR||(cloud?'docs/development-completion/cloud-screens':'docs/development-completion/screens');
if(process.env.CHATGUN_FULL_SYSTEM_SCREEN_DIR&&!/^test-results\/[a-z0-9/-]+$/u.test(dir))throw Error('Invalid isolated screenshot output');
if(cloud&&(process.env.CHATGUN_ISOLATED_STAGING!=='issue13'||origin!=='https://issue13.chatgun-issue13-staging.pages.dev'||cloud.databaseId!=='275d9820-6aec-494a-8bb5-b7ed9b8b74cc'))throw Error('Not the authorized isolated fixture environment');mkdirSync(dir,{recursive:true});
for(const width of[390,768,1440])test(`complete handler-driven social and moderation journey ${width}`,async({browser})=>{
 const sessions=cloud?.sessions||JSON.parse(readFileSync('/tmp/chatgun-issue16-local-sessions.json')),contexts={};
 async function actor(kind){const s=sessions[kind+width],id=s.userId||kind+width,context=await browser.newContext({baseURL:origin,ignoreHTTPSErrors:true,viewport:{width,height:900},permissions:['geolocation'],geolocation:{latitude:13.75,longitude:100.5,accuracy:10}});contexts[kind]=context;for(const[name,value]of[['__Host-cg_session',s.token],['__Host-cg_csrf',s.csrf]])await context.addCookies([{name,value,url:origin,secure:true,sameSite:'Lax'}]);return{context,page:await context.newPage(),id,s};}
 const owner=await actor('owner'),viewer=await actor('viewer'),moderator=await actor('moderator');
 const write=(a,path,data,moderation=false)=>a.context.request.post('/api/social/'+path,{headers:{origin,'x-csrf-token':a.s.csrf,...(moderation?{'x-moderation-purpose':'Full local synthetic workflow verification'}:{})},data});
 try{
  for(const a of[owner,viewer])expect((await write(a,'discovery',{action:'location',latitude:13.75,longitude:100.5,accuracy:5})).status()).toBe(200);
  await owner.page.goto('/?tab=profile');await expect(owner.page.locator('#profile-form')).toBeVisible();
  await owner.page.locator('#profile-form [name=name]').fill('เจ้าของทดสอบ '+width);await owner.page.locator('#profile-form [name=bio]').fill('ประวัติสำหรับระบบทดสอบแยกเท่านั้น');await owner.page.locator('#profile-form [name=interests]').fill('กาแฟ, ดนตรี');await owner.page.locator('#profile-form button[type=submit]').click();await expect(owner.page.locator('#toast')).toContainText('บันทึกโปรไฟล์แล้ว');await owner.page.reload();await expect(owner.page.locator('#profile-form [name=bio]')).toHaveValue('ประวัติสำหรับระบบทดสอบแยกเท่านั้น');
  await viewer.page.goto('/');await expect(viewer.page.locator('#people-grid .photo-card').first()).toHaveAttribute('data-person',viewer.id);await viewer.page.locator('[data-person-open="'+owner.id+'"]').click();await expect(viewer.page.locator('[data-private-album]')).toHaveAttribute('data-album-state','locked');expect(await viewer.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await viewer.page.screenshot({path:dir+'/profile-'+width+'.png'});
  await viewer.page.locator('[data-action=chat]').first().click();await viewer.page.locator('.composer input[name=body]').fill('สวัสดีจากการทดสอบหน้าจอ '+width);await viewer.page.locator('.composer button[aria-label="ส่ง"]').click();await expect(viewer.page.locator('#thread .messages')).toContainText('สวัสดีจากการทดสอบหน้าจอ '+width);
  await owner.page.goto('/?tab=chat');const receipt=owner.page.waitForResponse(r=>new URL(r.url()).pathname==='/api/social/messages'&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='read'&&r.request().postDataJSON()?.target===viewer.id);await owner.page.locator('[data-chat="'+viewer.id+'"]').click();await expect(owner.page.locator('#thread .messages')).toContainText('สวัสดีจากการทดสอบหน้าจอ '+width);expect((await receipt).status()).toBe(200);
  const inbox=await(await owner.context.request.get('/api/social/conversations')).json();expect(inbox.conversations.find(c=>c.other_user_id===viewer.id).unread_count).toBe(0);
  const photos=[];
  for(const scope of['public','private']){
   await owner.page.goto('/app/me/'+(scope==='public'?'gallery':'private-gallery')+'/upload');await expect(owner.page.locator('#approved-gallery-upload')).toBeVisible();await owner.page.locator('#gallery-file-picker').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(ONE_PIXEL_PNG)});await owner.page.locator('#gallery-caption').fill('รูปสังเคราะห์ '+scope);
   const upload=owner.page.waitForResponse(r=>new URL(r.url()).pathname==='/api/social/gallery'&&r.request().method()==='POST');await owner.page.locator('[data-upload-submit]').click();const response=await upload;expect(response.status()).toBe(201);const{id}=await response.json();photos.push(id);await expect(owner.page.locator('[data-upload-success]')).toBeVisible();expect((await viewer.context.request.get('/api/social/media/'+id)).status()).toBe(404);
  }
  await moderator.page.goto('/app/moderation.html');await expect(moderator.page.locator('#moderation-status')).toContainText('โหลดข้อมูลเรียบร้อย');moderator.page.on('dialog',d=>d.accept('ตรวจรูปสังเคราะห์ในระบบทดสอบแยกเท่านั้น'));await moderator.page.getByRole('button',{name:'รอตรวจ',exact:true}).click();
  for(const id of photos){const card=moderator.page.locator('[data-media="'+id+'"]');await expect(card).toBeVisible();await card.getByRole('button',{name:'อนุมัติ',exact:true}).click();await expect(moderator.page.locator('[data-media="'+id+'"]')).toHaveCount(0);}
  await viewer.page.goto('/app/people/'+owner.id+'/gallery');await expect(viewer.page.locator('[data-photo="'+photos[0]+'"][data-gallery-action=view] img')).toHaveJSProperty('naturalWidth',1);await viewer.page.locator('[data-photo="'+photos[0]+'"][data-gallery-action=view]').click();await viewer.page.locator('#gallery-comment input[name=comment]').fill('ความคิดเห็นจาก fixture');await viewer.page.locator('#gallery-comment button').click();await expect(viewer.page.locator('.post-comments')).toContainText('ความคิดเห็นจาก fixture');await viewer.page.locator('[data-gallery-action=like]').click();await expect(viewer.page.locator('[data-gallery-action=like]')).toHaveAttribute('aria-pressed','true');expect(await viewer.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await viewer.page.screenshot({path:dir+'/public-gallery-'+width+'.png'});
  await viewer.page.goto('/app/people/'+owner.id);await viewer.page.locator('[data-private-album]').click();await expect(viewer.page.locator('#toast')).toContainText('อัปเดตสิทธิ์อัลบั้ม');
  await owner.page.goto('/?tab=chat');await owner.page.locator('[data-chat="'+viewer.id+'"]').click();await owner.page.locator('[data-album-action=approve]').click();await expect(owner.page.locator('[data-album-action=revoke]')).toBeVisible();
  await owner.page.locator('.picker-toggle').click();await owner.page.locator('[data-picker-asset="'+photos[1]+'"]').click();const sent=owner.page.waitForResponse(r=>new URL(r.url()).pathname==='/api/social/messages'&&r.request().method()==='POST'&&r.request().postDataJSON()?.action==='send');await owner.page.locator('.composer button[aria-label="ส่ง"]').click();expect((await sent).status()).toBe(200);expect((await viewer.context.request.get('/api/social/chat/media/'+photos[1])).status()).toBe(200);
  await viewer.page.reload();await expect(viewer.page.locator('[data-private-album]')).toHaveAttribute('data-album-state','unlocked');await viewer.page.locator('[data-private-album]').click();await expect(viewer.page.locator('[data-photo="'+photos[1]+'"][data-gallery-action=view] img')).toHaveJSProperty('naturalWidth',1);expect(await viewer.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await viewer.page.screenshot({path:dir+'/private-gallery-'+width+'.png'});await owner.page.screenshot({path:dir+'/chat-'+width+'.png'});
  const revoked=owner.page.waitForResponse(r=>new URL(r.url()).pathname==='/api/social/albums/access'&&r.request().method()==='POST');await owner.page.locator('[data-album-action=revoke]').click();expect((await revoked).status()).toBe(200);expect((await viewer.context.request.get('/api/social/media/'+photos[1])).status()).toBe(404);expect((await viewer.context.request.get('/api/social/chat/media/'+photos[1])).status()).toBe(404);await viewer.page.reload();await expect(viewer.page.locator('.lightbox')).toHaveCount(0);
  expect((await write(viewer,'ratings',{target:owner.id,score:4,comment:'รีวิวส่วนตัวทดสอบ'})).status()).toBe(201);await owner.page.goto('/?tab=reviews');await expect(owner.page.locator('#reviews-list')).toContainText('รีวิวส่วนตัวทดสอบ');expect((await(await viewer.context.request.get('/api/social/ratings')).json()).ratings).toHaveLength(0);
  expect((await write(viewer,'reports',{target:owner.id,category:'harassment',details:'รายงานทดสอบระบบแยก ไม่มีบุคคลจริง'})).status()).toBe(201);await moderator.page.getByRole('button',{name:'รายงานผู้ใช้',exact:true}).click();await expect(moderator.page.locator('#moderation-results')).toContainText('รายงานทดสอบระบบแยก');await moderator.page.screenshot({path:dir+'/moderation-'+width+'.png',fullPage:true});
  expect((await write(viewer,'blocks',{action:'block',target:owner.id})).status()).toBe(200);expect((await write(viewer,'messages',{action:'send',target:owner.id,body:'blocked send'})).status()).toBe(403);expect((await viewer.context.request.get('/api/social/media/'+photos[0])).status()).toBe(404);
  expect((await write(viewer,'blocks',{action:'unblock',target:owner.id})).status()).toBe(200);await viewer.page.goto('/');await expect(viewer.page.locator('#social-view')).toBeVisible();expect(await viewer.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await viewer.page.screenshot({path:dir+'/discovery-'+width+'.png',fullPage:true});
 }finally{for(const c of Object.values(contexts))await c.close();}
});

test('optional API failure leaves profile and navigation usable, with explicit retry',async({browser})=>{
 const s=(cloud?.sessions||JSON.parse(readFileSync('/tmp/chatgun-issue16-local-sessions.json'))).viewer390,context=await browser.newContext({baseURL:origin,ignoreHTTPSErrors:true});try{for(const[name,value]of[['__Host-cg_session',s.token],['__Host-cg_csrf',s.csrf]])await context.addCookies([{name,value,url:origin,secure:true,sameSite:'Lax'}]);const page=await context.newPage();let fail=true;await page.route('**/api/social/moderation/notifications',r=>fail?r.fulfill({status:503,json:{message:'Temporary isolated failure'}}):r.continue());await page.goto('/?tab=profile');await expect(page.locator('#profile-form')).toBeVisible();await expect(page.locator('#disabled-view')).toBeHidden();await expect(page.locator('#section-recovery')).toContainText('ผลการดูแลสื่อ');fail=false;await page.locator('#section-retry').click();await expect(page.locator('#section-recovery')).toBeHidden();}finally{await context.close();}
});

for(const width of[390,768,1440])test(`held account real-handler privacy and deletion journey ${width}`,async({browser})=>{
 const fixtureSessions=cloud?.sessions||JSON.parse(readFileSync('/tmp/chatgun-issue16-local-sessions.json'));
 const s=fixtureSessions['held'+width];
 const context=await browser.newContext({baseURL:origin,ignoreHTTPSErrors:true,viewport:{width,height:900}});
 try{
  for(const[name,value]of[['__Host-cg_session',s.token],['__Host-cg_csrf',s.csrf]])await context.addCookies([{name,value,url:origin,secure:true,sameSite:'Lax'}]);
  const page=await context.newPage();
  const me=await(await context.request.get('/api/auth/me')).json();expect(me.ageSafetyReviewRequired).toBe(true);expect(me.canLinkAccounts).toBe(false);
  for(const path of['profile','discovery','conversations','gallery','online'])expect((await context.request.get('/api/social/'+path)).status()).toBe(403);
  await page.goto('/account.html');await expect(page.locator('#age-safety-notice')).toBeVisible();await expect(page.locator('#linking')).toBeHidden();await expect(page.locator('#open-social')).toBeHidden();await expect(page.locator('#session-management')).toBeVisible();await expect(page.locator('.auth-navigation')).toBeHidden();await expect(page.locator('#account-appeals-link')).toBeHidden();
  await page.locator('#age-safety-notice a[href="mailto:chatgun.social@gmail.com"]').focus();await expect(page.locator('#age-safety-notice a[href="mailto:chatgun.social@gmail.com"]')).toBeFocused();
  await expect(page.locator('#eligibility-review')).toBeVisible();
  await page.locator('#eligibility-reason').fill('ขอทบทวนข้อมูลสิทธิ์ที่เคยแจ้ง โดยไม่ส่งวันเกิดหรือเอกสารส่วนตัว');
  await page.locator('#eligibility-form button').click();await expect(page.locator('#eligibility-history')).toContainText('รอทบทวน');
  page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'ถอนคำขอทบทวน (ข้อจำกัดยังคงอยู่)',exact:true}).click();await expect(page.locator('#eligibility-history')).toContainText('ถอนคำขอแล้ว');
  await page.locator('#eligibility-reason').fill('ยื่นข้อมูลคำขอแก้ไขใหม่สำหรับการตรวจสิทธิ์ตามแบบทดสอบระบบ');await page.locator('#eligibility-form button').click();await expect(page.locator('#eligibility-form')).toBeHidden();
  const admin=fixtureSessions['moderator'+width],otherId=fixtureSessions['other'+width].userId||'other'+width,adminContext=await browser.newContext({baseURL:origin,ignoreHTTPSErrors:true,viewport:{width,height:900}});
  try{
    for(const[name,value]of[['__Host-cg_session',admin.token],['__Host-cg_csrf',admin.csrf]])await adminContext.addCookies([{name,value,url:origin,secure:true,sameSite:'Lax'}]);
    const adminPage=await adminContext.newPage();adminPage.on('dialog',d=>d.accept(d.message().includes('รหัสบัญชีภายใน')?otherId:d.message().startsWith('บทบาท:')?'report_reviewer':d.message().includes('ระยะเวลาสิทธิ์')?'2':'รอแนวทางกฎหมายและมาตรการคุ้มครองที่ได้รับอนุมัติ'));await adminPage.goto('/app/moderation.html');
    await adminPage.getByRole('button',{name:'คำขอทบทวนสิทธิ์ตามอายุ',exact:true}).click();await expect(adminPage.locator('[data-eligibility]')).toHaveCount(1);
    await adminPage.getByRole('button',{name:'รอแนวทางอนุมัติ',exact:true}).click();await expect(adminPage.locator('[data-eligibility]')).toHaveCount(0);
    await adminPage.getByRole('button',{name:'บัญชีสมาชิก',exact:true}).click();await expect(adminPage.locator('#moderation-results')).toContainText('คิวอ่านอย่างเดียว');
    expect(await adminPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await adminPage.getByRole('button',{name:'คำขอลบบัญชี',exact:true}).click();await expect(adminPage.locator('#moderation-status')).toContainText('โหลดข้อมูลเรียบร้อย');
    await adminPage.getByRole('button',{name:'สิทธิ์ผู้ดูแล',exact:true}).click();await adminPage.getByRole('button',{name:'ให้สิทธิ์ที่มีวันหมดอายุ',exact:true}).click();
    const granted=adminPage.locator('#moderation-results article').filter({has:adminPage.getByRole('heading',{name:otherId,exact:true})});await expect(granted).toHaveCount(1);
    await granted.getByRole('button',{name:'ถอนสิทธิ์',exact:true}).click();await expect(granted).toHaveCount(0);
    await adminPage.screenshot({path:dir+'/admin-member-operations-'+width+'.png',fullPage:true});
  }finally{await adminContext.close();}
  await page.reload();await expect(page.locator('#eligibility-history')).toContainText('รอแนวทางที่ได้รับอนุมัติ');
  expect((await context.request.get('/api/social/profile')).status()).toBe(403);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:dir+'/held-account-'+width+'.png',fullPage:true});
  await page.locator('#delete-start').click();await expect(page.locator('#delete-confirm')).toBeVisible();await expect(page.locator('#delete-confirm button')).toHaveCSS('background-color','rgb(163, 38, 69)');await page.locator('#delete-phrase').fill('ลบบัญชีถาวร');await page.locator('#delete-confirm button').click();await expect(page.getByRole('heading',{name:'ลบบัญชีแล้ว',exact:true})).toBeVisible();
  expect((await context.request.get('/api/auth/me')).status()).toBe(401);expect((await context.request.get('/api/social/profile')).status()).toBe(401);
 }finally{await context.close();}
});

for(const width of[390,768,1440])test(`non-owner fixture account settings, session listing and deletion ${width}`,async({browser})=>{
 const s=(cloud?.sessions||JSON.parse(readFileSync('/tmp/chatgun-issue16-local-sessions.json')))['other'+width],context=await browser.newContext({baseURL:origin,ignoreHTTPSErrors:true,viewport:{width,height:900}});
 try{for(const[name,value]of[['__Host-cg_session',s.token],['__Host-cg_csrf',s.csrf]])await context.addCookies([{name,value,url:origin,secure:true,sameSite:'Lax'}]);const page=await context.newPage();await page.goto('/account.html');await expect(page.locator('#session-management')).toBeVisible();await expect(page.locator('#session-list')).toContainText('เซสชันนี้');await expect(page.locator('#account-moderation-link')).toBeHidden();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.locator('#delete-start').click();await expect(page.locator('#delete-confirm')).toBeVisible();await page.locator('#delete-phrase').fill('ลบบัญชีถาวร');await page.locator('#delete-confirm button').click();await expect(page.getByRole('heading',{name:cloud?.deletionMedia?.some(m=>m.width===width)?'ปิดบัญชีและเริ่มลบข้อมูลแล้ว':'ลบบัญชีแล้ว',exact:true})).toBeVisible();expect((await context.request.get('/api/auth/me')).status()).toBe(401);expect((await context.request.get('/api/social/profile')).status()).toBe(401);await page.screenshot({path:dir+'/non-owner-fixture-deletion-'+width+'.png'});
 }finally{await context.close();}
});

// Account-only UI: synthetic local API responses; never run on a remote fixture
// or open a real provider consent screen. Server behavior is covered separately
// by the schema-21 public-account-only unit/integration tests.
for(const width of [390,1280]) test(`private account-only onboarding and profile edit ${width}`,async({browser})=>{
  test.skip(Boolean(cloud),'Local browser test only');
  const ctx=await browser.newContext({baseURL:origin,ignoreHTTPSErrors:true,viewport:{width,height:844}});
  const page=await ctx.newPage(),errors=[],unexpected=[],submitted=[];
  let name='Synthetic Account',creating=true;
  page.on('pageerror',e=>errors.push(e.message));
  try{
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin){await route.abort();return;}
      if(!url.pathname.startsWith('/api/')){await route.continue();return;}
      const path=url.pathname,method=route.request().method();
      const json=body=>route.fulfill({json:body,status:200});
      if(path==='/api/social/config')return json({socialAppEnabled:true,adultOnboardingEnabled:true,publicAccountOnly:true});
      if(path==='/api/auth/me')return json({user:{id:'synthetic',displayName:name},nextPath:creating?'/app/?onboarding=1':'/app/',acceptanceRequired:false});
      if(path==='/api/social/profile'&&method==='GET')return json({profile:{user_id:'synthetic',name}});
      if(path==='/api/social/onboarding/member'&&method==='POST'){
        const body=route.request().postDataJSON();submitted.push(body);
        name=body.name;creating=false;return json({profile:{user_id:'synthetic',name}});
      }
      if(path==='/api/social/profile'&&method==='POST'){
        const body=route.request().postDataJSON();submitted.push(body);
        name=body.name;return json({profile:{user_id:'synthetic',name}});
      }
      unexpected.push(method+' '+path);await route.fulfill({status:404,json:{code:'feature_disabled'}});
    });
    await page.goto('/app/?onboarding=1');
    const form=page.locator('#public-profile-form');
    await expect(form).toBeVisible();
    await expect(form.locator('input')).toHaveCount(1);
    await expect(page.locator('#social-view')).toBeHidden();
    await expect(page.locator('.sidebar')).toBeHidden();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    await form.locator('input[name=name]').fill('Private Member');
    await form.locator('button[type=submit]').click();
    await page.waitForURL(origin+'/app/');
    await expect(page.locator('#public-account-title')).toHaveText('บัญชี ChatGun ของคุณ');
    await form.locator('input[name=name]').fill('Updated Name');
    await form.locator('button[type=submit]').click();
    await expect(page.locator('#public-profile-status')).toHaveText('บันทึกชื่อที่แสดงแล้ว');
    expect(submitted).toEqual([{name:'Private Member'},{action:'edit',name:'Updated Name'}]);
    expect(unexpected).toEqual([]);
    expect(errors).toEqual([]);
  }finally{await ctx.close();}
});
