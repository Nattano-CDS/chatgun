import { expect, test } from "@playwright/test";

const config = {
  socialAppEnabled: true,
  adultOnboardingEnabled: true,
  adultNoticeVersion: "adult-preview-v1",
  publicDiscoveryEnabled: true,
  friendRequestsEnabled: false,
  messagingEnabled: true,
  mediaUploadEnabled: false,
  ratingsEnabled: true,
  identityVerificationEnabled: false,
  demoModeEnabled: false,
  gameEnabled: false,
  emailOtpEnabled: false,
  mobileOtpEnabled: false,
};

async function mockSocialApi(page) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/social/messages") {
      const body = route.request().method() === "GET" ? { messages: [
        { id: "message-1", sender_user_id: "friend-1", receiver_user_id: "me", body: "สวัสดี ยินดีที่ได้รู้จัก", media_id: null, unsent_at: null, read_at: null, created_at: 1_790_000_100 },
      ], hasMore: false } : { ok: true };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    }
    const responses = {
      "/api/social/config": config,
      "/api/auth/me": { user: { id: "me", displayName: "นัท" }, providers: ["google"], recentlyAuthenticated: true },
      "/api/social/profile": { profile: { user_id: "me", name: "นัท", gender: "ไม่ระบุ", bio: "ชอบทำความรู้จักเพื่อนใหม่", interests: "กาแฟ, เทคโนโลยี", discovery_visible: 0 } },
      "/api/social/discovery": { locationFresh: true, people: [
        { user_id: "near-1", name: "มิน", gender: "หญิง", bio: "ชอบคาเฟ่และถ่ายรูป", interests: "กาแฟ, ถ่ายรูป", distance: 82, rating: 4.8, rating_count: 12 },
        { user_id: "near-2", name: "ต้น", gender: "ชาย", bio: "วิ่งและท่องเที่ยว", interests: "วิ่ง, ท่องเที่ยว", distance: 640, rating: 4.5, rating_count: 6 },
      ] },
      "/api/social/conversations": { conversations: [
        { id: "r1", other_user_id: "friend-1", requested_by: "friend-1", status: "accepted", name: "พลอย", gender: "หญิง", bio: "เพื่อนใน ChatGun", last_message_at: 1_790_000_100, last_message_body: "เจอกันที่คาเฟ่", last_message_sender_id: "me", unread_count: 0 },
      ] },
      "/api/social/ratings": { ratings: [{ id: "v1", score: 5, comment: "สุภาพและเป็นมิตร", sender_name: "พลอย", created_at: 1_790_000_000 }] },
      "/api/social/blocks": { blocked: [] },
      "/api/social/gallery": { photos: [], comments: [], owner: "me" },
      "/api/social/media/appeals": { appeals: [], appealable: [] },
      "/api/social/moderation/notifications": { notifications: [] },
    };
    const body = responses[url.pathname];
    await route.fulfill({ status: body ? 200 : 404, contentType: "application/json", body: JSON.stringify(body || { code: "not_found", error: "ไม่พบ" }) });
  });
}

async function enableMedia(page) {
  await page.route("**/api/social/config", (route) => route.fulfill({ json: { ...config, mediaUploadEnabled: true } }));
}

test.beforeEach(async ({ page }) => {
  await mockSocialApi(page);
});

test('restricted public account reaches account privacy/deletion and appeal controls instead of a retry dead end',async({page})=>{
 await page.route('**/api/social/profile',r=>r.fulfill({status:403,json:{code:'account_access_restricted',message:'บัญชีถูกระงับสิทธิ์'}}));
 await page.route('**/api/social/config',r=>r.fulfill({json:{...config,accountModerationEnabled:true}}));
 await page.goto('/app/');await expect(page).toHaveURL(/\/account(?:\.html)?\?access=restricted$/);
 await expect(page.locator('#account-appeals-link')).toBeVisible();
 await expect(page.locator('#account-appeals-link')).toHaveAttribute('href','/app/appeals.html');
 await expect(page.locator('#deletion')).toBeVisible();await expect(page.locator('#logout')).toBeVisible();
});

test('authenticated chat deep link opens the actual inbox immediately',async({page})=>{
  await page.goto('/?tab=chat');await expect(page.locator('#chat-tab')).toBeVisible();
  await expect(page.locator('#near-tab')).not.toBeVisible();await expect(page.locator('[data-chat="friend-1"]')).toBeVisible();
});

test('approved location publication resumes after refresh and survives transient device errors', async ({ page }) => {
  const actions = [];
  await page.route('**/api/social/profile', route => route.fulfill({ json: {
    profile: { user_id: 'me', name: 'นัท', discovery_visible: 1 },
  } }));
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/social/discovery')
      actions.push(request.postDataJSON()?.action);
  });
  await page.addInitScript(() => {
    let nextWatch = 0;
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => ({ state: 'granted', onchange: null }) } });
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
      watchPosition(success, failure) {
        const id = ++nextWatch;
        setTimeout(() => success({ coords: { latitude: 13.75, longitude: 100.5, accuracy: 10 } }), 0);
        setTimeout(() => failure({ code: 2 }), 20);
        return id;
      },
      clearWatch() {},
      getCurrentPosition(success) { success({ coords: { latitude: 13.75, longitude: 100.5, accuracy: 10 } }); },
    } });
  });
  await page.goto('/app/');
  await expect.poll(() => actions.filter(action => action === 'location').length).toBe(1);
  await expect(page.locator('#location-toggle')).toHaveText('ปิดตำแหน่ง');
  await expect(page.locator('#location-banner')).toBeHidden();
  await page.reload();
  await expect.poll(() => actions.filter(action => action === 'location').length).toBe(2);
  await expect(page.locator('#location-toggle')).toHaveText('ปิดตำแหน่ง');
  await expect(page.locator('#location-banner')).toBeHidden();
  expect(actions).not.toContain('hide');
});

test('refresh with an existing location lease does not request temporary browser permission again', async ({page})=>{
  let fresh=true;
  const actions=[];
  await page.route('**/api/social/profile',route=>route.fulfill({json:{profile:{user_id:'me',name:'Local test member',discovery_visible:1,located_at:Math.floor(Date.now()/1000)}}}));
  await page.route('**/api/social/discovery**',route=>{
    if(route.request().method()==='POST'){actions.push(route.request().postDataJSON().action);return route.fulfill({json:{profile:{discovery_visible:1}}});}
    return route.fulfill({json:{locationFresh:fresh,people:[]}});
  });
  await page.addInitScript(()=>{
    window.__locationReads=0;
    Object.defineProperty(navigator,'permissions',{configurable:true,value:{query:async()=>({state:'prompt',onchange:null})}});
    Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
      watchPosition(){window.__locationReads++;return 1;},clearWatch(){},getCurrentPosition(){window.__locationReads++;}
    }});
  });
  await page.goto('/app/');
  await expect(page.locator('#app')).toHaveAttribute('aria-busy','false');
  await expect(page.locator('#location-toggle')).toHaveText('ปิดตำแหน่ง');
  await expect(page.locator('#location-banner')).toBeHidden();
  await expect(page.locator('#location-resume')).toBeHidden();
  expect(await page.evaluate(()=>window.__locationReads)).toBe(0);
  await page.reload();
  await expect(page.locator('#app')).toHaveAttribute('aria-busy','false');
  await expect(page.locator('#location-toggle')).toHaveText('ปิดตำแหน่ง');
  await expect(page.locator('#location-banner')).toBeHidden();
  expect(await page.evaluate(()=>window.__locationReads)).toBe(0);
  expect(actions).toEqual([]);
  fresh=false;
  await page.reload();
  await expect(page.locator('#app')).toHaveAttribute('aria-busy','false');
  await expect(page.locator('#location-resume')).toBeVisible();
  await expect(page.locator('#location-banner')).toBeHidden();
  expect(await page.evaluate(()=>window.__locationReads)).toBe(0);
  await page.locator('#location-resume').click();
  expect(await page.evaluate(()=>window.__locationReads)).toBe(1);
});

test('a granted browser permission does not reactivate a server-disabled location preference',async({page})=>{
  await page.addInitScript(()=>{
    window.__locationReads=0;
    Object.defineProperty(navigator,'permissions',{configurable:true,value:{query:async()=>({state:'granted',onchange:null})}});
    Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
      watchPosition(){window.__locationReads++;return 1;},clearWatch(){},getCurrentPosition(){window.__locationReads++;}
    }});
  });
  await page.goto('/app/');
  await expect(page.locator('#app')).toHaveAttribute('aria-busy','false');
  await expect(page.locator('#location-toggle')).toHaveText('เปิดตำแหน่ง');
  await expect(page.locator('#location-banner')).toBeVisible();
  await page.reload();
  await expect(page.locator('#app')).toHaveAttribute('aria-busy','false');
  await expect(page.locator('#location-toggle')).toHaveText('เปิดตำแหน่ง');
  await expect(page.locator('#location-banner')).toBeVisible();
  expect(await page.evaluate(()=>window.__locationReads)).toBe(0);
});

test('opening Location hides the entire banner, and the real privacy control can turn it off',async({page})=>{
  let enabled=false, locatedAt=null;
  const actions=[];
  await page.route('**/api/social/config',r=>r.fulfill({json:{...config,publicSocialCore:true,ratingsEnabled:false,mediaUploadEnabled:false,onlineStatusEnabled:false}}));
  const profile=()=>({user_id:'me',name:'Local test member',bio:'',interests:'',gender:'ไม่ระบุ',discovery_visible:enabled?1:0,located_at:locatedAt});
  await page.route('**/api/social/profile',route=>{
    if(route.request().method()==='POST'&&route.request().postDataJSON().action==='hide'){actions.push('profile-hide');enabled=false;locatedAt=null;}
    return route.fulfill({json:{profile:profile()}});
  });
  await page.route('**/api/social/discovery**',route=>{
    if(route.request().method()==='POST'){const action=route.request().postDataJSON().action;actions.push(action);enabled=action==='location';locatedAt=enabled?Math.floor(Date.now()/1000):null;return route.fulfill({json:{profile:profile()}});}
    return route.fulfill({json:{locationFresh:enabled,people:[]}});
  });
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'permissions',{configurable:true,value:{query:async()=>({state:'granted',onchange:null})}});
    Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
      watchPosition(success){setTimeout(()=>success({coords:{latitude:13.75,longitude:100.5,accuracy:10}}),10);return 1;},
      clearWatch(){},getCurrentPosition(success){success({coords:{latitude:13.75,longitude:100.5,accuracy:10}});}
    }});
  });
  await page.goto('/app/');
  await expect(page.locator('#location-banner')).toBeVisible();
  await page.locator('#location-toggle').click();
  await expect.poll(()=>actions.includes('location')).toBe(true);
  await expect(page.locator('#location-banner')).toBeHidden();
  await expect(page.locator('#location-resume')).toBeHidden();
  await page.reload();
  await expect(page.locator('#app')).toHaveAttribute('aria-busy','false');
  await expect(page.locator('#location-banner')).toBeHidden();
  await page.locator('#primary-nav [data-tab=profile]').click();
  await page.locator('#cg-profile-menu').click();
  await expect(page.locator('#public-profile-settings #hide-discovery')).toBeVisible();
  await page.locator('#hide-discovery').click();
  await expect.poll(()=>actions.includes('profile-hide')).toBe(true);
  await page.locator('#primary-nav [data-tab=near]').click();
  await expect(page.locator('#location-banner')).toBeVisible();
  await expect(page.locator('#location-toggle')).toHaveText('เปิดตำแหน่ง');
  await page.reload();
  await expect(page.locator('#location-banner')).toBeVisible();
});

test('mobile software keyboard leaves no navigation-sized gap below the chat composer', async ({ page }) => {
  await page.addInitScript(() => {
    const viewport = new EventTarget();
    Object.defineProperty(viewport, 'height', { value: 900, writable: true });
    Object.defineProperty(viewport, 'offsetTop', { value: 0, writable: true });
    Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
    window.__resizeTestViewport = (height, offsetTop = 0) => {
      viewport.height = height;
      viewport.offsetTop = offsetTop;
      viewport.dispatchEvent(new Event('resize'));
      viewport.dispatchEvent(new Event('scroll'));
    };
  });
  await page.goto('/app/?tab=chat');
  await page.locator('[data-chat="friend-1"]').click();
  await page.locator('#thread input[name=body]').focus();
  await page.evaluate(() => window.__resizeTestViewport(500, 140));
  await expect(page.locator('body')).toHaveAttribute('data-keyboard-open', 'true');
  await expect(page.locator('#app .sidebar')).toHaveCSS('visibility', 'hidden');
  await expect.poll(() => page.locator('#thread .composer').evaluate(node => Math.round(node.getBoundingClientRect().bottom - window.visualViewport.offsetTop))).toBe(500);
  await page.evaluate(() => window.__resizeTestViewport(220, 140));
  await expect.poll(() => page.locator('#thread .composer').evaluate(node => Math.round(node.getBoundingClientRect().bottom - window.visualViewport.offsetTop))).toBeLessThanOrEqual(220);
});

test('chat timeline stays chronological and preserves intentional reading position', async ({ page }) => {
  await page.clock.install();
  const makeMessage = (id, createdAt, body, sender = 'friend-1') => ({ id, sender_user_id: sender, receiver_user_id: sender === 'me' ? 'friend-1' : 'me', body, media_id: null, unsent_at: null, read_at: null, created_at: createdAt });
  const recent = Array.from({ length: 22 }, (_, index) => makeMessage(`recent-${String(index).padStart(2, '0')}`, 200 + index, `recent ${index}`));
  recent.push(makeMessage('same-b', 222, 'same timestamp B'), makeMessage('same-a', 222, 'same timestamp A'));
  const older = Array.from({ length: 8 }, (_, index) => makeMessage(`older-${String(index).padStart(2, '0')}`, 100 + index, `older ${index}`));
  await page.route('**/api/social/messages*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (request.method() === 'GET') return route.fulfill({ json: { messages: url.searchParams.has('before') ? older.slice().reverse() : recent.slice().reverse(), hasMore: !url.searchParams.has('before') } });
    const body = request.postDataJSON();
    if (body.action === 'send') recent.push(makeMessage(`sent-${recent.length}`, 300 + recent.length, body.body, 'me'));
    await route.fulfill({ json: { ok: true } });
  });
  await page.goto('/app/?tab=chat');
  await page.locator('[data-chat="friend-1"]').click();
  const host = page.locator('#thread .messages'), timeline = host.locator('[data-timeline-key]');
  await expect(timeline).toHaveCount(24);
  expect(await timeline.evaluateAll(nodes => nodes.map(node => node.dataset.timelineKey))).toEqual([
    ...Array.from({ length: 22 }, (_, index) => `message:recent-${String(index).padStart(2, '0')}`),
    'message:same-a', 'message:same-b',
  ]);
  await expect.poll(() => host.evaluate(node => node.scrollHeight - node.scrollTop - node.clientHeight)).toBeLessThanOrEqual(3);
  expect(await host.evaluate(node => getComputedStyle(node).flexDirection)).toBe('column');

  await page.locator('#thread input[name=body]').fill('outgoing at bottom');
  await page.locator('#thread .composer').getByRole('button', { name: 'ส่ง' }).click();
  await expect(host.locator('.message').last()).toContainText('outgoing at bottom');
  await expect.poll(() => host.evaluate(node => node.scrollHeight - node.scrollTop - node.clientHeight)).toBeLessThanOrEqual(3);

  recent.push(makeMessage('incoming-near-bottom', 400, 'incoming near bottom'));
  await page.clock.fastForward(10_100);
  await expect(host.locator('.message').last()).toContainText('incoming near bottom');
  await expect.poll(() => host.evaluate(node => node.scrollHeight - node.scrollTop - node.clientHeight)).toBeLessThanOrEqual(3);

  await page.clock.fastForward(32);
  await host.evaluate(node => { node.scrollTop = 0; });
  expect(await host.evaluate(node => node.scrollHeight - node.scrollTop - node.clientHeight)).toBeGreaterThan(80);
  const readingTop = await host.evaluate(node => node.scrollTop);
  recent.push(makeMessage('incoming-while-reading', 401, 'incoming while reading'));
  await page.clock.fastForward(10_100);
  await expect(page.locator('#thread .new-messages-indicator')).toBeVisible();
  expect(await host.evaluate(node => node.scrollTop)).toBe(readingTop);
  await page.locator('#thread .new-messages-indicator').click();
  await expect(page.locator('#thread .new-messages-indicator')).toBeHidden();
  await expect.poll(() => host.evaluate(node => node.scrollHeight - node.scrollTop - node.clientHeight)).toBeLessThanOrEqual(3);

  await page.clock.fastForward(32);
  await host.evaluate(node => { node.scrollTop = 0; });
  const anchor = host.locator('[data-timeline-key]').first();
  const anchorKey = await anchor.getAttribute('data-timeline-key'), anchorTop = await anchor.evaluate(node => node.getBoundingClientRect().top);
  await page.locator('#thread .load-older').click();
  await expect(timeline).toHaveCount(35);
  const anchored = host.locator(`[data-timeline-key="${anchorKey}"]`);
  await expect(anchored).toBeVisible();
  expect(Math.abs(await anchored.evaluate(node => node.getBoundingClientRect().top) - anchorTop)).toBeLessThanOrEqual(2);
  expect((await timeline.evaluateAll(nodes => nodes.map(node => node.dataset.timelineKey))).slice(0, 8)).toEqual(
    Array.from({ length: 8 }, (_, index) => `message:older-${String(index).padStart(2, '0')}`),
  );

  await page.reload();
  await page.locator('[data-chat="friend-1"]').click();
  await expect(page.locator('#thread .message').last()).toContainText('incoming while reading');
  await expect.poll(() => page.locator('#thread .messages').evaluate(node => node.scrollHeight - node.scrollTop - node.clientHeight)).toBeLessThanOrEqual(3);
});

test('real-time chat appends from account B to account A', async ({ page, context }) => {
  await page.clock.install();
  const pageB = await context.newPage();
  await pageB.clock.install();
  await mockSocialApi(pageB);
  const messages = [];
  const installAccount = async (targetPage, actor, peer, actorName, peerName) => {
    await targetPage.route('**/api/auth/me', route => route.fulfill({ json: { user: { id: actor, displayName: actorName }, providers: ['google'], recentlyAuthenticated: true } }));
    await targetPage.route('**/api/social/profile', route => route.fulfill({ json: { profile: { user_id: actor, name: actorName, direct_messages_enabled: 1, discovery_visible: 0 } } }));
    await targetPage.route('**/api/social/conversations*', route => route.fulfill({ json: { conversations: [{ other_user_id: peer, name: peerName, direct_messages_enabled: 1, unread_count: 0, last_message_at: messages.at(-1)?.created_at || 1, last_message_body: messages.at(-1)?.body || '' }] } }));
    await targetPage.route('**/api/social/messages*', async route => {
      const request = route.request();
      if (request.method() === 'GET') return route.fulfill({ json: { messages: messages.slice().reverse(), hasMore: false } });
      const body = request.postDataJSON();
      if (body.action === 'send') messages.push({ id: `dual-${messages.length}`, sender_user_id: actor, receiver_user_id: peer, body: body.body, created_at: 500 + messages.length });
      await route.fulfill({ json: { ok: true } });
    });
  };
  await installAccount(page, 'me', 'friend-1', 'Account A', 'Account B');
  await installAccount(pageB, 'friend-1', 'me', 'Account B', 'Account A');
  await Promise.all([page.goto('/app/?tab=chat'), pageB.goto('/app/?tab=chat')]);
  await page.locator('[data-chat="friend-1"]').click();
  await pageB.locator('[data-chat="me"]').click();
  await pageB.locator('#thread input[name=body]').fill('B to A real-time');
  await pageB.locator('#thread .composer').getByRole('button', { name: 'ส่ง' }).click();
  await expect(pageB.locator('#thread .message').last()).toContainText('B to A real-time');
  await page.clock.fastForward(10_100);
  await expect(page.locator('#thread .message').last()).toContainText('B to A real-time');
  await expect.poll(() => page.locator('#thread .messages').evaluate(node => node.scrollHeight - node.scrollTop - node.clientHeight)).toBeLessThanOrEqual(3);
});

test("root is the authenticated discovery entry while welcome retains marketing", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/$/u);
  await expect(page.getByRole("heading", { name: "คนใกล้คุณ" })).toBeVisible();
  await expect(page.locator("#people-grid .person-card")).toHaveCount(3);
  await page.goto("/welcome");
  await expect(page.getByRole("heading", { name: /เรื่องดี ๆ เริ่มต้นจาก/u })).toBeVisible();
});

test('authenticated shortcut is session-owned, deduplicated and independent of discovery visibility',async({page})=>{
 await page.route('**/api/social/profile',r=>r.fulfill({json:{profile:{user_id:'me',name:'นัท',bio:'โปรไฟล์ส่วนตัว',discovery_visible:0}}}));
 await page.route('**/api/social/discovery?*',r=>r.fulfill({json:{locationFresh:true,people:[{user_id:'me',name:'stale API copy',distance:1},{user_id:'other',name:'สมาชิกอื่น',distance:250}]}}));
 await page.goto('/');
 const first=page.locator('#people-grid .person-card').first();
 await expect(first).toHaveAttribute('data-person','me');await expect(first.locator('.person-name')).toHaveText('นัท');
 await expect(page.locator('#people-grid [data-person=me]')).toHaveCount(1);
 await expect(first.locator('.card-distance,[data-action],.verify-badge')).toHaveCount(0);
 await expect(page.locator('#people-count')).toHaveText('1');
 await page.locator('#people-search').fill('ไม่ตรงกับชื่อของคุณ');await expect(page.locator('#people-grid .person-card')).toHaveCount(1);
 await first.locator('.card-open').click();await expect(page).toHaveURL(/people\/me$/);await expect(page.locator('.full-name-row')).toContainText('นัท');
});

test('gallery failed comment keeps its draft and inline reason; likes are disabled while pending',async({page})=>{
 await enableMedia(page);
 let likes=0,comments=0;
 const waitForGalleryPost=action=>page.waitForResponse(response=>{
  if(response.request().method()!=='POST'||new URL(response.url()).pathname!=='/api/social/gallery')return false;
  try{return response.request().postDataJSON()?.action===action;}catch{return false;}
 });
 await page.route('**/api/social/gallery**',async r=>{
  if(r.request().method()==='GET')return r.fulfill({json:{owner:'near-1',photos:[{id:'fixture-photo',visibility:'public',owner:'near-1',caption:'ภาพสมมติ',like_count:0}],comments:[]}});
  const body=r.request().postDataJSON();
  if(body.action==='comment'){comments++;await new Promise(resolve=>setTimeout(resolve,150));return r.fulfill(comments===1?{status:403,json:{error:'ไม่มีสิทธิ์ส่งความคิดเห็น'}}:{json:{ok:true}});}
  likes++;await new Promise(resolve=>setTimeout(resolve,300));await r.fulfill(likes===1?{status:503,json:{error:'บันทึก Like ไม่สำเร็จ กรุณาลองอีกครั้ง'}}:{json:{ok:true}});
 });
 const galleryLoaded=page.waitForResponse(response=>response.request().method()==='GET'&&new URL(response.url()).pathname==='/api/social/gallery'&&new URL(response.url()).searchParams.get('photo')==='fixture-photo');
 await page.goto('/app/people/near-1/gallery/fixture-photo');await galleryLoaded;await expect(page.locator('.lightbox-shell')).toBeVisible();
 const comment=page.locator('#gallery-comment input[name=comment]'),submit=page.locator('#gallery-comment button');
 await expect(submit).toBeDisabled();await comment.fill('ข้อความชั่วคราว');await expect(submit).toBeEnabled();await comment.fill('');await expect(submit).toBeDisabled();await comment.fill('   ');await expect(submit).toBeDisabled();
 await comment.fill('ความคิดเห็นสมมติที่ยังส่งไม่สำเร็จ');await expect(submit).toBeEnabled();
 const commentResponse=waitForGalleryPost('comment');await submit.click();await expect(comment).toBeDisabled();await expect(submit).toBeDisabled();await expect(page.locator('.post-like')).toBeDisabled();await commentResponse;
 await expect(page.locator('[data-post-feedback]')).toHaveAttribute('role','alert');await expect(page.locator('[data-post-feedback]')).toHaveText('ไม่มีสิทธิ์ส่งความคิดเห็น');
 await expect(comment).toBeEnabled();await expect(page.locator('.post-like')).toBeEnabled();await expect(comment).toHaveValue('ความคิดเห็นสมมติที่ยังส่งไม่สำเร็จ');await comment.fill('ร่างหลังแก้ข้อผิดพลาด');await expect(submit).toBeEnabled();
 const recoveredComment=waitForGalleryPost('comment');await submit.click();await recoveredComment;await expect(comment).toHaveValue('');await expect(submit).toBeDisabled();
  const firstLikeResponse=waitForGalleryPost('like');await page.locator('.post-like').click();await expect(page.locator('.post-like')).toBeDisabled();await firstLikeResponse;await expect(page.locator('.post-like')).toBeEnabled();expect(likes).toBe(1);
  await expect(page.locator('.post-like svg')).toHaveCount(1);await expect(page.locator('[data-post-feedback]')).toHaveText('บันทึก Like ไม่สำเร็จ กรุณาลองอีกครั้ง');
  const secondLikeResponse=waitForGalleryPost('like');await page.locator('.post-like').click();await expect(page.locator('.post-like')).toBeDisabled();
  await page.locator('#gallery-comment input[name=comment]').fill('ร่างที่แก้ระหว่างกด Like');await expect(page.locator('#gallery-comment button')).toBeDisabled();
  await secondLikeResponse;await expect(page.locator('.post-like')).toBeEnabled();await expect(page.locator('#gallery-comment input[name=comment]')).toHaveValue('ร่างที่แก้ระหว่างกด Like');
  await expect(page.locator('[data-post-feedback]')).toBeHidden();
  const response=waitForGalleryPost('like');
  await page.locator('.post-like').click();await page.keyboard.press('Escape');await response;
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await expect(page.locator('.lightbox-shell')).toHaveCount(0);await expect(page).toHaveURL(/\/people\/near-1\/gallery$/);
  await page.keyboard.press('Escape');await expect(page.locator('#profile-dialog')).toBeHidden();
});

test('public photo stays open without a private grant and foreground updates preserve comment draft',async({page})=>{
 await enableMedia(page);
 await page.clock.install();let updated=false;
 await page.route('**/api/social/gallery?*',r=>r.fulfill({json:{owner:'near-1',album:{granted:false,request:null},photos:[{id:'public-refresh',visibility:'public',caption:'รูปสาธารณะ',like_count:updated?2:0}],comments:updated?[{id:'new',sender_name:'ผู้แสดงความคิดเห็นทดสอบ',body:'ความคิดเห็นใหม่'}]:[]}}));
 await page.goto('/app/people/near-1/gallery/public-refresh');await expect(page.locator('.lightbox-shell')).toBeVisible();await page.locator('#gallery-comment input[name=comment]').fill('ร่างที่ต้องรักษาไว้');updated=true;await page.clock.fastForward(11000);
 await expect(page.locator('.lightbox-shell')).toBeVisible();await expect(page.locator('.post-comments')).toContainText('ความคิดเห็นใหม่');await expect(page.locator('#gallery-comment input[name=comment]')).toHaveValue('ร่างที่ต้องรักษาไว้');await expect(page.locator('#gallery-comment button')).toBeEnabled();
});
test('core configuration outage exposes a working recovery action without fake members',async({page})=>{
 let failed=true;await page.route('**/api/social/config',r=>failed?r.fulfill({status:503,json:{message:'Temporary failure'}}):r.fulfill({json:config}));await page.goto('/');await expect(page.locator('#disabled-view')).toBeVisible();await expect(page.locator('#people-grid .person-card')).toHaveCount(0);failed=false;await page.locator('#service-retry').click();await expect(page.locator('#social-view')).toBeVisible();await expect(page.locator('#disabled-view')).toBeHidden();
});
test('unread badges refresh across screens and opt-in foreground notifications do not require hidden polling',async({page})=>{
 await page.clock.install();await page.addInitScript(()=>{window.notificationSamples=[];window.Notification=class{static permission='granted';constructor(title,options){window.notificationSamples.push({title,body:options.body});}};});let unread=0;
 await page.route('**/api/social/conversations',r=>r.fulfill({json:{conversations:[{other_user_id:'friend-1',name:'ผู้ทดสอบ',unread_count:unread,last_message_at:1}]}}));
 await page.goto('/');await expect(page.locator('#social-view')).toBeVisible();unread=1;await page.clock.fastForward(31000);await expect(page.locator('#message-badge')).toHaveText('1');expect(await page.evaluate(()=>window.notificationSamples.length)).toBe(0);
 await page.evaluate(()=>localStorage.setItem('chatgun-notifications','enabled'));unread=2;await page.clock.fastForward(31000);await expect.poll(()=>page.evaluate(()=>window.notificationSamples.length)).toBe(1);expect(await page.evaluate(()=>window.notificationSamples[0].body)).toBe('มีข้อความหรือคำขอใหม่');
});

test('moderation withdrawal clears an already-open photo on permission refresh',async({page})=>{
  await enableMedia(page);
  let released=true;
  await page.route('**/api/social/gallery?*',r=>r.fulfill({json:{owner:'near-1',album:{granted:false,request:null},photos:released?[{id:'withdrawn',visibility:'public',review_status:'released',caption:'รูปสมมติ'}]:[],comments:[]}}));
  await page.goto('/app/people/near-1/gallery/withdrawn');await expect(page.locator('.lightbox-shell')).toBeVisible();
  released=false;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.lightbox-shell')).toHaveCount(0);await expect(page).toHaveURL(/near-1\/gallery$/);await expect(page.locator('.gallery-grid .tile')).toHaveCount(0);
});

test("chat messages flow oldest-to-newest with latest at bottom and older-page scroll preserved", async ({ page }) => {
  const makeMessage = (n) => ({
    id: `chat-order-${n}`,
    sender_user_id: n % 2 ? "friend-1" : "me",
    receiver_user_id: n % 2 ? "me" : "friend-1",
    body: `chronology-${String(n).padStart(2, "0")}`,
    media_id: null, unsent_at: null, read_at: null, created_at: 1_790_002_000 + n,
  });
  const latest = Array.from({ length: 32 }, (_, i) => makeMessage(i + 12));
  const older = Array.from({ length: 12 }, (_, i) => makeMessage(i));
  await page.route("**/api/social/messages?*", (route) => {
    const olderRequest = new URL(route.request().url()).searchParams.has("before");
    return route.fulfill({ json: { messages: (olderRequest ? older : latest).slice().reverse(), hasMore: !olderRequest } });
  });
  await page.goto("/app/");
  await page.locator('#primary-nav button[data-tab="chat"]').click();
  await page.locator('#conversation-list [data-chat="friend-1"]').click();

  const history = page.locator("#thread .messages");
  const bubbles = history.locator(".message");
  await expect(bubbles).toHaveCount(32);
  await expect(bubbles.first()).toContainText("chronology-12");
  await expect(bubbles.last()).toContainText("chronology-43");
  const positions = await bubbles.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top));
  expect(positions[0]).toBeLessThan(positions.at(-1));
  await expect.poll(() => history.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(100);
  await expect.poll(() => history.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(4);

  await history.evaluate((el) => { el.scrollTop = 0; });
  const anchor = bubbles.filter({ hasText: "chronology-12" });
  const before = await anchor.evaluate((el) => el.getBoundingClientRect().top);
  await history.locator(".load-older").click();
  await expect(bubbles).toHaveCount(44);
  await expect(bubbles.first()).toContainText("chronology-00");
  const after = await anchor.evaluate((el) => el.getBoundingClientRect().top);
  expect(Math.abs(after - before)).toBeLessThan(8);
});

test("desktop social shell preserves discovery, direct chat, reviews, and profile without game", async ({ page }, testInfo) => {
  await page.goto("/app/");
  await expect(page.getByRole("heading", { name: "คนใกล้คุณ" })).toBeVisible();
  await expect(page.getByText("มิน")).toBeVisible();
  await expect(page.getByText("ต้น", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "เกม" })).toHaveCount(0);
  await page.locator('#primary-nav button[data-tab="reviews"]').click();
  await expect(page.locator("#reviews-list").getByText("สุภาพและเป็นมิตร")).toBeVisible();
  await page.locator('#primary-nav button[data-tab="chat"]').click();
  await expect(page.locator("#conversation-list").getByText("คุณ: เจอกันที่คาเฟ่")).toBeVisible();
  await page.getByRole("button", { name: /พลอย/u }).click();
  await expect(page.getByText("ระวังการหลอกโอนเงินและขอข้อมูลส่วนตัว")).toBeVisible();
  await expect(page.getByText("สวัสดี ยินดีที่ได้รู้จัก")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("social-desktop.png"), fullPage: true });
});

test("mobile social shell uses bottom navigation and remains usable", async ({ page }, testInfo) => {
  await page.goto("/app/");
  await expect(page.locator(".sidebar")).toBeVisible();
  await expect(page.locator("#people-grid .person-card")).toHaveCount(3);
  await page.locator('#primary-nav button[data-tab="profile"]').click();
  await expect(page.getByRole("button", { name: "บันทึกโปรไฟล์" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("social-mobile.png"), fullPage: true });
});

test("disabled social environment reveals no member features", async ({ page }) => {
  await page.unroute("**/api/**");
  await page.route("**/api/social/config", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...config, socialAppEnabled: false }) }));
  await page.goto("/app/");
  await expect(page.getByRole("heading", { name: "ChatGun กำลังเตรียมเปิดให้บริการ" })).toBeVisible();
  await expect(page.locator("#social-view")).toBeHidden();
});

test("member profile routes are deep-linkable and preserve browser history", async ({ page }) => {
  await page.goto("/app/people/near-1");
  await expect(page).toHaveURL(/\/app\/people\/near-1$/u);
  await expect(page.locator("#profile-dialog")).toBeVisible();
  await expect(page.locator("#profile-dialog").getByRole("heading", { name: "มิน",exact:true })).toBeVisible();
  await page.locator("#profile-dialog [data-close-profile]").click();
  await expect(page).toHaveURL(/\/$/u);
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/people\/near-1$/u);
  await expect(page.locator("#profile-dialog")).toBeVisible();
});

test('coarse live distance does not silently remove the server-authorized rating workflow',async({page})=>{
  // The live API never sends the exact 100m location threshold or can_rate.
  await page.goto('/app/people/near-2');
  await expect(page.locator('.full-profile-actions [data-action=rate]')).toBeEnabled();
  await page.locator('.full-profile-actions [data-action=rate]').click();
  await expect(page.locator('#rating-dialog')).toBeVisible();
  await expect(page.locator('#rating-form input[name=target]')).toHaveValue('near-2');
});

test('source header switches out discovery controls; gallery distinguishes loading failure from empty and retries',async({page})=>{
  await enableMedia(page);
  await page.goto('/app/');await page.locator('#primary-nav [data-tab=chat]').click();
  await expect(page.locator('.toolbar .discovery-controls')).toHaveCount(0);
  await expect(page.locator('.toolbar>.toolbar-page')).toHaveText('แชท');
  await page.locator('#primary-nav [data-tab=profile]').click();
  await expect(page.locator('.toolbar .discovery-controls')).toHaveCount(0);
  await page.locator('#primary-nav [data-tab=near]').click();
  await expect(page.locator('.toolbar .discovery-controls')).toBeVisible();
  let fail=true;
  await page.route('**/api/social/gallery?**',r=>r.fulfill(fail?{status:503,json:{message:'temporarily unavailable'}}:{json:{photos:[],comments:[],owner:'near-2'}}));
  await page.locator('#people-grid [data-person="near-2"] .card-open').click();
  await expect(page.locator('#toast')).toContainText('โหลด Gallery ไม่สำเร็จ');
  await page.locator('.profile-gallery-button').click();await expect(page.locator('.gallery-experience [role=alert]')).toBeVisible();
  await expect(page.locator('.gallery-experience .viewer-hint')).toHaveCount(0);
  fail=false;await page.locator('[data-retry-gallery]').click();
  await expect(page.locator('.gallery-experience [role=alert]')).toHaveCount(0);
  await expect(page.locator('.gallery-experience .viewer-hint')).toContainText('ยังไม่มีรูป');
});

test("legacy browser demo data remains private and never displays a retirement panel", async ({ page }) => {
  await page.goto("/app/");
  await expect(page.locator("#app")).toHaveAttribute("aria-busy","false");
  const legacy={name:"local fictional snapshot",photos:[],messages:[]};
  await page.evaluate(async snapshot=>{
    const db=await new Promise((resolve,reject)=>{
      const req=indexedDB.open("chatgun-demo",1);
      req.onupgradeneeded=()=>req.result.createObjectStore("state");
      req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });
    await new Promise((resolve,reject)=>{
      const tx=db.transaction("state","readwrite");
      tx.objectStore("state").put(snapshot,"chatgun-browser-demo-v1");
      tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
    });
    db.close();
  },legacy);
  const retiredRequests=[];
  page.on("request",request=>{if(new URL(request.url()).pathname.endsWith("/retire-demo.js"))retiredRequests.push(request.url());});
  await page.reload();
  await expect(page.locator("#app")).toHaveAttribute("aria-busy","false");
  await expect(page.locator("#retired-demo")).toHaveCount(0);
  await expect(page.getByText("เลิกใช้ข้อมูลตัวอย่างแล้ว",{exact:true})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"ลบเฉพาะข้อมูลตัวอย่าง"})).toHaveCount(0);
  await page.locator('#primary-nav button[data-tab="profile"]').click();
  await expect(page.locator("#retired-demo")).toHaveCount(0);
  expect(retiredRequests).toEqual([]);
  const retained=await page.evaluate(async ()=>{
    const db=await new Promise((resolve,reject)=>{const req=indexedDB.open("chatgun-demo");req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
    const snapshot=await new Promise((resolve,reject)=>{const req=db.transaction("state","readonly").objectStore("state").get("chatgun-browser-demo-v1");req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
    db.close();return snapshot;
  });
  expect(retained).toEqual(legacy);
});

test("retired demo cannot be re-enabled by a stale configuration flag", async ({ page }) => {
  await page.unroute("**/api/**");
  await page.route("**/api/social/config", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...config, socialAppEnabled: false, demoModeEnabled: true }) }));
  await page.goto("/app/");
  await expect(page.getByRole('heading',{name:'ChatGun กำลังเตรียมเปิดให้บริการ'})).toBeVisible();
  await expect(page.getByRole("button", { name: "ลองโหมดสาธิตแบบไม่บันทึกลงเซิร์ฟเวอร์" })).toHaveCount(0);
  await expect(page.locator("#demo-banner")).toHaveCount(0);
  await expect(page.locator("#people-grid .person-card")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "เกม" })).toHaveCount(0);
});

test("profile names cannot break out of text or media attributes", async ({ page }) => {
  const payload='x" onerror="alert(1)';
  await page.route('**/api/social/profile**',route=>route.fulfill({json:{profile:{user_id:new URL(route.request().url()).searchParams.get('user')||'me',name:payload,gender:'ไม่ระบุ',bio:'Local-only escaping test',interests:''}}}));
  await page.goto('/app/people/injection-fixture');
  await expect(page.locator(".full-name-row h1")).toHaveText(payload);
  await expect(page.locator("#profile-dialog img[onerror]")).toHaveCount(0);
  await expect(page.locator("#profile-dialog [onmouseover],#profile-dialog [onfocus]")).toHaveCount(0);
});

test("real-data shell never substitutes demo photos when uploads are disabled", async ({ page }) => {
  await page.goto("/app/");
  await page.locator('#primary-nav button[data-tab="profile"]').click();
  await expect(page.locator('#manage-gallery')).toBeHidden();
  await expect(page.locator('#view-own-profile')).toBeHidden();
  await expect(page.locator('#gallery-upload')).toBeHidden();
  await expect(page.locator('#my-gallery img')).toHaveCount(0);
  await expect(page.locator('script[src*="demo-"]')).toHaveCount(0);
});

test("social shell reports offline state and recovers when connectivity returns", async ({ page, context }) => {
  await page.goto("/app/");
  await expect(page.locator("#app")).toHaveAttribute("aria-busy", "false");
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.locator("#global-status")).toContainText("ออฟไลน์");
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator("#toast")).toHaveText("กลับมาออนไลน์แล้ว");
});

test("daily image quota disables only the exhausted category while chat text remains available", async ({ page }) => {
  await page.route("**/api/social/config", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ ...config, mediaUploadEnabled: true }),
  }));
  await page.route("**/api/social/upload-quotas", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      timezone: "Asia/Bangkok",
      localDay: "2026-10-16",
      resetsAt: 1_797_353_200,
      chat: { limit: 10, used: 10, reserved: 0, remaining: 0 },
      gallery: { limit: 10, used: 10, reserved: 0, remaining: 0 },
    }),
  }));
  await page.goto("/app/");
  await page.locator('#primary-nav button[data-tab="profile"]').click();
  await expect(page.locator("#gallery-upload-quota")).toContainText("อัปโหลดรูปแกลเลอรีครบขีดจำกัดรายวันแล้ว");
  await expect(page.locator('#gallery-upload input[type="file"]')).toBeDisabled();
  await page.locator('#primary-nav button[data-tab="chat"]').click();
  await page.getByRole("button", { name: /พลอย/u }).click();
  await expect(page.locator("#chat-upload-quota")).toContainText("ยังส่งข้อความได้");
  await expect(page.locator('#thread input[name="file"]')).toBeDisabled();
  await expect(page.locator('#thread input[name="body"]')).toBeEnabled();
  await expect(page.locator("#thread .composer").getByRole("button", { name: "ส่ง", exact: true })).toBeEnabled();
});

test('approved public text-social shell shows the usable features without requesting closed media',async({page})=>{
 const requests=[],writes=[];
 page.on('request',r=>{
  const url=new URL(r.url());
  if(url.pathname.startsWith('/api/social/'))requests.push(url.pathname);
  if(r.method()==='POST'&&url.pathname.startsWith('/api/social/'))writes.push(r.postDataJSON());
 });
 const friend={other_user_id:'friend-1',user_id:'friend-1',name:'พลอย',gender:'ไม่ระบุ',status:'accepted',requested_by:'me',direct_messages_enabled:1};
 await page.route('**/api/social/config',r=>r.fulfill({json:{...config,publicSocialCore:true,friendRequestsEnabled:true,ratingsEnabled:false,mediaUploadEnabled:false,moderationToolsEnabled:true,adminAccessStandaloneEnabled:true,onlineStatusEnabled:false}}));
 await page.route('**/api/social/relationships',r=>r.fulfill({json:{relationships:[friend]}}));
 await page.route('**/api/social/moderation/capabilities',r=>r.fulfill({status:403,json:{code:'admin_session_required'}}));
 await page.route('**/api/social/discovery**',r=>r.fulfill({json:r.request().method()==='POST'?{profile:{user_id:'me',name:'นัท',discovery_visible:1}}:{locationFresh:true,people:[{...friend,distance:5000,distance_label:'ในบริเวณใกล้เคียง'}]}}));
 await page.goto('/app/');
 await expect(page.locator('#social-view')).toBeVisible();
 await expect(page.locator('#app')).toHaveAttribute('aria-busy','false');
 await expect(page.locator('#public-account-view')).toBeHidden();
 await expect(page.locator('#primary-nav [data-tab=reviews]')).toBeHidden();
 await expect(page.locator('#friends-nav')).toBeVisible();
 await expect(page.locator('#section-recovery')).toBeHidden();
 await expect(page.locator('#people-grid [data-person=friend-1]')).toBeVisible();
 await expect(page.locator('#people-grid .discovery-ad')).toHaveCount(0);
 await page.locator('#primary-nav [data-tab=profile]').click();
 await expect(page.locator('#profile-form select[name=gender]')).toBeHidden();
 await expect(page.locator('#manage-gallery')).toBeHidden();
 await expect(page.locator('#view-own-profile')).toBeVisible();
 await expect(page.locator('#appealable-media')).toBeHidden();
 await expect(page.locator('#public-profile-home')).toBeVisible();
 await expect(page.locator('#cg-profile-friend-count')).toHaveText('1');
 await expect(page.locator('#cg-profile-photos-tab')).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('#cg-profile-photos')).toBeVisible();
 await expect(page.locator('#cg-photo-add')).toBeDisabled();
 await page.locator('#cg-profile-about-tab').click();
 await expect(page.locator('#cg-profile-interests')).toContainText('กาแฟ');
 await expect(page.locator('#cg-profile-photos')).toBeHidden();
 await page.locator('#cg-profile-edit').click();
 await expect(page.locator('#profile-form')).toBeVisible();
 await page.locator('#profile-form input[name=name]').fill('นัทแก้ไข');
 await page.route('**/api/social/profile',r=>r.fulfill({json:{profile:{user_id:'me',name:'นัทแก้ไข',gender:'ไม่ระบุ',bio:'ชอบทำความรู้จักเพื่อนใหม่',interests:'กาแฟ, เทคโนโลยี',discovery_visible:0}}}));
 await page.locator('#profile-form button[type=submit]').click();
 await expect(page.locator('#cg-profile-name')).toHaveText('นัทแก้ไข');
 await expect(page.locator('#cg-profile-photos-tab')).toHaveAttribute('aria-pressed','true');
 expect(writes.some(body=>body?.action==='edit'&&body?.name==='นัทแก้ไข')).toBe(true);
 await page.locator('#cg-profile-menu').click();
 await expect(page.locator('#public-profile-settings')).toBeVisible();
 await expect(page.locator('#direct-contact-toggle')).toBeVisible();
 await expect(page.locator('#blocked-list')).toBeVisible();
 await expect(page.locator('#public-profile-settings a[href="/account.html"]')).toBeVisible();
 await page.locator('#public-profile-settings [data-cg-profile-home]').click();
 await expect(page.locator('#public-profile-home')).toBeVisible();
 await page.locator('#view-own-profile').click();
 await expect(page.locator('.cg-member-profile')).toBeVisible();
 await expect(page.locator('#cg-member-photos')).toBeVisible();
 await page.locator('[data-cg-member-tab=about]').click();
 await expect(page.locator('#cg-member-about')).toBeVisible();
 await page.locator('.cg-member-profile [data-close-profile]').click();
 await page.setViewportSize({width:320,height:760});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 await page.locator('#primary-nav [data-tab=chat]').click();
 await page.locator('[data-chat="friend-1"]').click();
 await expect(page.locator('#thread .messages')).toContainText('สวัสดี');
 await expect(page.locator('#thread input[type=file]')).toHaveCount(0);
 await expect(page.locator('#thread input[name=body]')).toBeEnabled();
 expect(requests.filter(p=>['/api/social/gallery','/api/social/ratings','/api/social/media/appeals','/api/social/verification','/api/social/chat-assets','/api/social/upload-quotas','/api/social/moderation/capabilities'].includes(p))).toEqual([]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('public profile gallery adds phone photos, shows moderation status, selects and removes through isolated APIs',async({page})=>{
  const {ONE_PIXEL_PNG}=await import('../test/helpers/image.js');
  // A fully decodable baseline JPEG, not the structural sanitizer fixture.
  const validJpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx7/2wBDAQUFBQcGBw4ICA4eFBEUHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh7/wAARCAAYABgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAMH/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AgQGtqgAAAAAP/9k=','base64');
  const requests=[];
  let photos=[];
  // Inspect the actual fetch body at its browser boundary too. WebKit's
  // network interception may omit binary POST data even when the request has it.
  await page.addInitScript(()=>{
    const original=window.fetch.bind(window);
    window.fetch=async (input,init)=>{
      if(String(input)==='/api/social/public-gallery'&&init?.headers?.['content-type']==='image/jpeg'){
        const body=init.body instanceof ArrayBuffer?new Uint8Array(init.body):new Uint8Array(await init.body.arrayBuffer());
        window.__galleryUploadEvidence={size:body.byteLength,magic:[...body.slice(0,3)]};
      }
      return original(input,init);
    };
  });
  const core={...config,publicSocialCore:true,profileGalleryEnabled:true,friendRequestsEnabled:true,ratingsEnabled:false,mediaUploadEnabled:false,moderationToolsEnabled:true,adminAccessStandaloneEnabled:true,onlineStatusEnabled:false};
  await page.route('**/api/social/config',r=>r.fulfill({json:core}));
  await page.route('**/api/social/relationships',r=>r.fulfill({json:{relationships:[]}}));
  await page.route('**/api/social/public-gallery**',async r=>{
    const req=r.request(),url=new URL(req.url());requests.push(req.method()+' '+url.pathname);
    if(url.pathname.includes('/media/'))return r.fulfill({contentType:'image/jpeg',body:validJpeg});
    if(req.method()==='GET')return r.fulfill({json:{photos,limit:12}});
    if(req.headers()['content-type']==='image/jpeg'){
      const payload=req.postDataBuffer();if(payload){expect(payload.byteLength).toBeLessThanOrEqual(512*1024);expect([...payload.subarray(0,3)]).toEqual([255,216,255]);}
      expect(req.headers()['idempotency-key']).toBeTruthy();
      photos=[{id:'p1',review_status:'pending',selected:false}];return r.fulfill({status:201,json:{id:'p1',reviewStatus:'pending'}});
    }
    const b=req.postDataJSON();if(b.action==='select')photos=photos.map(p=>({...p,selected:p.id===b.id}));
    if(b.action==='delete')photos=photos.filter(p=>p.id!==b.id);
    return r.fulfill({json:{ok:true}});
  });
  await page.goto('/app/?tab=profile');
  await expect(page.locator('#cg-photo-add')).toBeEnabled();
  await page.locator('#cg-photo-add').click();await expect(page.locator('#cg-profile-upload-dialog')).toBeVisible();
  await page.locator('#cg-profile-files').setInputFiles({name:'phone.png',mimeType:'image/png',buffer:Buffer.from(ONE_PIXEL_PNG)});
  await expect(page.locator('#cg-upload-submit')).toBeEnabled();await expect(page.locator('#cg-upload-previews img')).toHaveCount(1);
  await page.locator('#cg-upload-submit').click();await expect(page.locator('#cg-profile-upload-dialog')).toBeHidden();
  const sent=await page.evaluate(()=>window.__galleryUploadEvidence);
  expect(sent?.size).toBeGreaterThan(0);expect(sent.size).toBeLessThanOrEqual(512*1024);expect(sent.magic).toEqual([255,216,255]);
  await expect(page.locator('#cg-profile-gallery')).toContainText('รอผู้ดูแลตรวจสอบ');await expect(page.locator('#cg-profile-gallery img')).toHaveCount(0);
  await page.locator('[data-cg-photo="p1"]').click();await expect(page.locator('[data-cg-photo-action="select"]')).toBeDisabled();
  await page.locator('[data-cg-photo-close]').click();
  photos=[{id:'p1',review_status:'released',selected:false}];
  await page.locator('#primary-nav [data-tab=near]').click();await page.locator('#primary-nav [data-tab=profile]').click();
  await expect(page.locator('#cg-profile-gallery img')).toHaveCount(1);
  await expect.poll(()=>page.locator('#cg-profile-gallery img').evaluate(img=>img.complete&&img.naturalWidth)).toBe(24);
  await page.locator('[data-cg-photo="p1"]').click();
  await page.locator('[data-cg-photo-action="select"]').click();
  await expect(page.locator('#cg-profile-avatar img')).toHaveCount(1);
  await expect.poll(()=>page.locator('#cg-profile-avatar img').evaluate(img=>img.complete&&img.naturalWidth)).toBe(24);
  await page.locator('[data-cg-photo="p1"]').click();page.once('dialog',d=>d.accept());await page.locator('[data-cg-photo-action="delete"]').click();
  await expect(page.locator('#cg-profile-gallery [data-cg-photo]')).toHaveCount(0);
  expect(requests).toContain('POST /api/social/public-gallery');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('post-review gallery shows acknowledged pending images normally and preserves legacy review hold',async({page})=>{
 const {ONE_PIXEL_PNG}=await import('../test/helpers/image.js');
 let photos=[{id:'legacy-pending',review_status:'pending',displayable:false,selected:false}];
 const core={...config,publicSocialCore:true,profileGalleryEnabled:true,profileGalleryImmediatePublication:true,friendRequestsEnabled:true,ratingsEnabled:false,mediaUploadEnabled:false,moderationToolsEnabled:true,adminAccessStandaloneEnabled:true,onlineStatusEnabled:false};
 await page.route('**/api/social/config',r=>r.fulfill({json:core}));
 await page.route('**/api/social/relationships',r=>r.fulfill({json:{relationships:[]}}));
 await page.route('**/api/social/public-gallery**',async r=>{
   const req=r.request(),url=new URL(req.url());
   if(url.pathname.includes('/media/'))return r.fulfill({contentType:'image/png',body:Buffer.from(ONE_PIXEL_PNG)});
   if(req.method()==='GET')return r.fulfill({json:{photos,limit:12}});
   if(req.headers()['content-type']==='image/jpeg'){
     expect(req.headers()['x-chatgun-gallery-publication']).toBe('immediate-v3');
     photos.unshift({id:'post-review-photo',review_status:'pending',displayable:true,selected:false});
     return r.fulfill({status:201,json:{id:'post-review-photo',reviewStatus:'pending',displayable:true}});
   }
   if(req.postDataJSON().action==='select')photos=photos.map(p=>({...p,selected:p.id===req.postDataJSON().id}));
   return r.fulfill({json:{ok:true}});
 });
 await page.goto('/app/?tab=profile');
 await expect(page.locator('[data-cg-photo="legacy-pending"]')).toContainText('รอผู้ดูแลตรวจสอบ');
 await page.locator('#cg-photo-add').click();
 await expect(page.locator('#cg-upload-publication-notice')).toContainText('แสดงทันที');
 await expect(page.locator('#cg-upload-submit')).toHaveText('เผยแพร่รูป');
 await page.locator('#cg-profile-files').setInputFiles({name:'phone.png',mimeType:'image/png',buffer:Buffer.from(ONE_PIXEL_PNG)});
 await expect(page.locator('#cg-upload-submit')).toBeEnabled();await page.locator('#cg-upload-submit').click();
 await expect(page.locator('#cg-profile-upload-dialog')).toBeHidden();
 await expect(page.locator('[data-cg-photo="post-review-photo"] img')).toBeVisible();
 await expect(page.locator('[data-cg-photo="legacy-pending"] img')).toHaveCount(0);
 await page.locator('[data-cg-photo="post-review-photo"]').click();
 await expect(page.locator('#cg-photo-detail img')).toBeVisible();
 await expect(page.locator('[data-cg-photo-action="select"]')).toBeEnabled();
 await page.locator('[data-cg-photo-action="select"]').click();
 await expect(page.locator('#cg-profile-avatar img')).toHaveCount(1);
 await page.reload();
 await expect(page.locator('[data-cg-photo="post-review-photo"] img')).toBeVisible();
 await page.locator('#view-own-profile').click();
 await expect(page.locator('[data-cg-member-photo="post-review-photo"] img')).toBeVisible();
 await expect(page.locator('[data-cg-member-photo="legacy-pending"]')).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
