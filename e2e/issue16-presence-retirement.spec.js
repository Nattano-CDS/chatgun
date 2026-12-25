import {test,expect} from '@playwright/test';
import {readFileSync,mkdirSync} from 'node:fs';
const evidence='docs/issue-16/screens';mkdirSync(evidence,{recursive:true});
async function login(browser,actor,width){
  const sessions=JSON.parse(readFileSync('/tmp/chatgun-issue16-local-sessions.json','utf8'));
  const context=await browser.newContext({
    ignoreHTTPSErrors:true,
    viewport:{width,height:900},
    permissions:['geolocation'],
    geolocation:{latitude:13.75,longitude:100.5,accuracy:10},
  });
  for(const [name,value] of [['__Host-cg_session',sessions[actor].token],['__Host-cg_csrf',sessions[actor].csrf]])await context.addCookies([{name,value,url:'https://localhost:8797',secure:true,sameSite:'Lax'}]);
  const page=await context.newPage();await page.goto('/');return {context,page};
}
for(const width of [390,768,1440]){
  test(`authenticated Online across four surfaces, opt-out and logout ${width}`,async({browser})=>{
    const ownerId='owner'+width,viewerId='viewer'+width;
    const owner=await login(browser,ownerId,width),viewer=await login(browser,viewerId,width);
    try{
      await expect(owner.page.locator('#social-view')).toBeVisible();
      await owner.page.locator('#primary-nav [data-tab=profile]').click();
      const onlineToggle=owner.page.locator('#online-status-toggle');
      await expect(onlineToggle).toBeEnabled();await expect(onlineToggle).not.toBeChecked();
      const preferenceResponse=owner.page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/api/social/online'&&response.request().postDataJSON()?.action==='preference');
      await onlineToggle.check();expect((await preferenceResponse).status()).toBe(200);
      await expect.poll(async()=>{const r=await viewer.context.request.get('/api/social/online?users='+ownerId);return (await r.json()).statuses?.[ownerId];}).toBe(true);
      await viewer.page.reload();await expect(viewer.page.locator(`[data-person=${ownerId}] .member-online-slot`)).toHaveText('ออนไลน์');
      await expect.poll(async()=>{try{await viewer.page.locator(`[data-person=${ownerId}]`).scrollIntoViewIfNeeded();return true;}catch{return false;}}).toBe(true);await viewer.page.screenshot({path:`${evidence}/online-discovery-${width}.png`});
      await viewer.page.locator(`[data-person=${ownerId}] .card-open`).click();await expect(viewer.page.locator('.full-name-row .member-online-slot')).toHaveText('ออนไลน์');
      await viewer.page.screenshot({path:`${evidence}/online-profile-${width}.png`});
      await viewer.page.locator('.full-profile-actions [data-action=chat]').click();
      await expect(viewer.page.locator('.thread-head .member-online-slot')).toHaveText('ออนไลน์');
      await viewer.page.locator('.composer input[name=body]').fill('ข้อความสำหรับทดสอบระบบเท่านั้น');await viewer.page.locator('.composer button[type=submit],.composer button.primary').click();
      await expect(viewer.page.locator(`[data-chat=${ownerId}] .member-online-slot`)).toHaveText('ออนไลน์');
      await viewer.page.screenshot({path:`${evidence}/online-chat-${width}.png`});
      expect(await viewer.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await owner.page.locator('#online-status-toggle').uncheck();await viewer.page.goto('/');await expect(viewer.page.locator(`[data-person=${ownerId}] .member-online-slot`)).toBeEmpty();
      await owner.page.locator('#online-status-toggle').check();
      const session=JSON.parse(readFileSync('/tmp/chatgun-issue16-local-sessions.json'))[ownerId];
      const logout=await owner.context.request.post('/api/auth/logout',{headers:{origin:'https://localhost:8797','x-csrf-token':session.csrf}});expect(logout.status()).toBe(200);
      await expect.poll(async()=>{const r=await viewer.context.request.get('/api/social/online?users='+ownerId);return (await r.json()).statuses[ownerId];}).toBe(false);
    }finally{await owner.context.close();await viewer.context.close();}
  });
  test(`prelaunch hides retired Demo permanently while preserving all browser data ${width}`,async({page})=>{
    await page.setViewportSize({width,height:900});
    await page.goto('https://localhost:8798/');
    await page.evaluate(async()=>{
      localStorage.setItem('unrelated-preference','keep');document.cookie='unrelated-session=keep; SameSite=Lax; path=/';
      const db=await new Promise(resolve=>{const r=indexedDB.open('chatgun-demo',1);r.onupgradeneeded=()=>r.result.createObjectStore('state');r.onsuccess=()=>resolve(r.result);});
      await new Promise(resolve=>{const tx=db.transaction('state','readwrite'),s=tx.objectStore('state');s.put({profile:{bio:'owner-edited'},gallery:[{url:'data:image/png;base64,c3ludGhldGlj'}],messages:{edited:'keep-in-export'}},'chatgun-browser-demo-v1');s.put({real:'keep'},'unrelated-key');tx.oncomplete=resolve;});db.close();
    });
    await page.reload();await expect(page.locator('#disabled-view')).toBeVisible();await expect(page.locator('#retired-demo')).toHaveCount(0);await expect(page.getByText('เลิกใช้ข้อมูลตัวอย่างแล้ว',{exact:true})).toHaveCount(0);
    await page.screenshot({path:`${evidence}/no-retirement-notice-${width}.png`,fullPage:true});
    await expect(page.locator('#people-grid .photo-card')).toHaveCount(0);await expect(page.locator('[data-online-user]')).toHaveCount(0);
    await expect(page.locator('[data-export-retired]')).toHaveCount(0);
    await expect(page.locator('[data-remove-retired]')).toHaveCount(0);
    await page.reload();await expect(page.locator('#retired-demo')).toHaveCount(0);
    const kept=await page.evaluate(async()=>{
      const db=await new Promise(resolve=>{const r=indexedDB.open('chatgun-demo');r.onsuccess=()=>resolve(r.result);});
      const read=key=>new Promise(resolve=>{const r=db.transaction('state').objectStore('state').get(key);r.onsuccess=()=>resolve(r.result);});
      const result=await read('unrelated-key'),demo=await read('chatgun-browser-demo-v1');
      db.close();return {result,demo,preference:localStorage.getItem('unrelated-preference'),cookie:document.cookie};
    });expect(kept.result).toEqual({real:'keep'});expect(kept.demo).toEqual({profile:{bio:'owner-edited'},gallery:[{url:'data:image/png;base64,c3ludGhldGlj'}],messages:{edited:'keep-in-export'}});expect(kept.preference).toBe('keep');expect(kept.cookie).toContain('unrelated-session=keep');
    await page.screenshot({path:`${evidence}/prelaunch-${width}.png`});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    for(const path of ['/assets/demo/network.json','/assets/demo/01.png','/app/demo-network.js','/app/demo-gallery.js','/app/demo-bootstrap.js','/app/retire-demo.js'])expect((await page.request.get('https://localhost:8798'+path)).status()).toBe(404);
  });
}
test('retired Demo stays hidden and a concurrent local edit is never deleted',async({page,context})=>{
  await page.goto('https://localhost:8798/');
  await page.evaluate(async()=>{const db=await new Promise(resolve=>{const r=indexedDB.open('chatgun-demo',1);r.onupgradeneeded=()=>r.result.createObjectStore('state');r.onsuccess=()=>resolve(r.result);});await new Promise(resolve=>{const tx=db.transaction('state','readwrite');tx.objectStore('state').put({messages:['original']},'chatgun-browser-demo-v1');tx.oncomplete=resolve;});db.close();});
  await page.reload();await expect(page.locator('#retired-demo')).toHaveCount(0);
  const second=await context.newPage();await second.goto('https://localhost:8798/');
  await second.evaluate(async()=>{const db=await new Promise(resolve=>{const r=indexedDB.open('chatgun-demo');r.onsuccess=()=>resolve(r.result);});await new Promise(resolve=>{const tx=db.transaction('state','readwrite');tx.objectStore('state').put({messages:['newer edit']},'chatgun-browser-demo-v1');tx.oncomplete=resolve;});db.close();});
  await page.reload();await expect(page.locator('#retired-demo')).toHaveCount(0);
  const retained=await page.evaluate(async()=>{const db=await new Promise(resolve=>{const r=indexedDB.open('chatgun-demo');r.onsuccess=()=>resolve(r.result);});const snapshot=await new Promise(resolve=>{const r=db.transaction('state').objectStore('state').get('chatgun-browser-demo-v1');r.onsuccess=()=>resolve(r.result);});db.close();return snapshot;});
  expect(retained.messages).toEqual(['newer edit']);
  await expect(second.locator('#retired-demo')).toHaveCount(0);await second.close();
});
