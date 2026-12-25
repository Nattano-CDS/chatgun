import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

const screenshotDirectory = resolve("test-results/screenshots");
const overviewRequests = [];
test.beforeAll(() => mkdirSync(screenshotDirectory, { recursive: true }));
test.beforeEach(() => { overviewRequests.length = 0; });

test.beforeEach(async ({ page }) => {
  await page.route('**/api/social/config',route=>route.fulfill({json:{socialAppEnabled:true,moderationToolsEnabled:true,accountModerationEnabled:false,adminAccessStandaloneEnabled:false}}));
  await page.route("**/api/social/moderation/**", async (route) => {
    const request = route.request(); const url = new URL(request.url());
    if (url.pathname === "/api/social/moderation/capabilities") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ canReviewReports: true, canReviewMedia: true, canReviewEligibility: false, canInspectMembers: false, canManageRoles: false, canModerateAccounts: false }) });
    }
    if (url.pathname === "/api/social/moderation/overview") {
      overviewRequests.push(request.headers());
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        counts: { pending: 1, general: 8, sensitive: 2, rejected: 3, reports: 2, userReports: 1, mediaReports: 1, appeals: 1, critical: 1, high: 1 },
        coverage: { timezone: "Asia/Bangkok", start: "19:00", end: "22:00", days: "every_day", weeklyHours: 21, isOpen: false, reportingAlwaysAvailable: true, immediateResponseGuaranteed: false },
        daily: { newLast24Hours: 4, resolvedLast24Hours: 2, oldestOpenAt: 1_790_000_000 },
        cleanup: { pending: 1, exhausted: 0 },
      }) });
    }
    if (url.pathname === "/api/social/moderation/media" && request.method() === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ media: [{
        media_id: "media-1", status: "pending", category: null, source: "manual", reason: "", revision: 0,
        created_at: 1_790_000_000, media_purpose: "gallery", content_type: "image/png", byte_size: 1024,
        owner_name: "<img src=x onerror=alert(1)>", report_count: 1,
      }], page: 1, hasMore: false }) });
    }
    if (url.pathname === "/api/social/moderation/media" && request.method() === "POST") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, revision: 1 }) });
    }
    if (url.pathname === "/api/social/moderation/media/media-1") {
      return route.fulfill({ status: 200, contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOon3AAAANhAdAA+3YLAAAAAElFTkSuQmCC", "base64") });
    }
    if (url.pathname === "/api/social/moderation/reports" && request.method() === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ reports: [{ id: "report-1", reason_code: "threat", details: "มีข้อความข่มขู่ที่ต้องประเมิน", status: "pending", created_at: 1_790_000_020, subject_name: "สมาชิกทดสอบ" }] }) });
    }
    if (url.pathname === "/api/social/moderation/media-reports") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ reports: [{ id: "media-report-1", media_id: "media-1", reason_code: "ncii", details: "สงสัยว่าเผยแพร่โดยไม่ได้รับความยินยอม", status: "pending", created_at: 1_790_000_010, media_purpose: "gallery", category: null }] }) });
    }
    if (url.pathname === "/api/social/moderation/appeals") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ appeals: [{ id: "appeal-1", media_id: "media-2", reason: "ขอให้ตรวจสอบผลการตัดสินอีกครั้ง", status: "pending", revision: 0, created_at: 1_790_000_030, category: "prohibited" }] }) });
    }
    return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "ไม่พบ" }) });
  });
});

test('standalone Cloudflare Admin bootstrap uses its own namespace and CSRF without member login', async ({page}, testInfo) => {
  let active=false, imageRequests=0;
  await page.route('**/api/social/config',r=>r.fulfill({json:{socialAppEnabled:true,moderationToolsEnabled:true,accountModerationEnabled:false,adminAccessStandaloneEnabled:true}}));
  await page.route('**/api/admin/**',async r=>{
    const url=new URL(r.request().url());
    if(url.pathname==='/api/admin/session'){
      if(r.request().method()==='POST'){
        expect(r.request().headers()['x-cg-admin-csrf']).toBe('local-ui-start-challenge');
        expect(r.request().postDataJSON()).toEqual({action:'start'});active=true;
      }
      return r.fulfill({json:{authentication:'cloudflare_access',authenticated:active,csrfToken:active?'local-ui-action-challenge':'local-ui-start-challenge'}});
    }
    expect(active).toBe(true);
    if(url.pathname==='/api/admin/overview')return r.fulfill({json:{counts:{pending:0,reports:0,appeals:0},daily:{newLast24Hours:0,resolvedLast24Hours:0},cleanup:{pending:0,exhausted:0},coverage:{start:'19:00',end:'22:00',timezone:'Asia/Bangkok'}}});
    if(url.pathname==='/api/admin/capabilities')return r.fulfill({json:{canReviewReports:true,canReviewMedia:true,canModerateAccounts:false}});
    if(url.pathname==='/api/admin/media')return r.fulfill({json:{media:[{media_id:'standalone-photo',status:'pending',media_purpose:'gallery',content_type:'image/png',byte_size:69,revision:0,created_at:1790000000}],hasMore:false}});
    if(url.pathname==='/api/admin/media/standalone-photo'){
      imageRequests+=1;
      expect(r.request().resourceType()).toBe('image');
      expect(r.request().headers()['x-moderation-purpose']).toBeUndefined();
      return r.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOon3AAAANhAdAA+3YLAAAAAElFTkSuQmCC','base64')});
    }
    return r.fulfill({status:404,json:{message:'Not a local UI fixture route'}});
  });
  await page.goto('/app/moderation.html');
  await expect(page.locator('#moderation-status')).toContainText('โหลดข้อมูลเรียบร้อยแล้ว');
  await expect(page.locator('#admin-access-logout')).toBeVisible();
  await page.getByRole('button',{name:'รอตรวจ',exact:true}).click();
  await expect(page.getByRole('button',{name:'เปิดรูปในพื้นที่ตรวจสอบ'})).toBeVisible();
  expect(imageRequests).toBe(0);
  await page.getByRole('button',{name:'เปิดรูปในพื้นที่ตรวจสอบ'}).click();
  const photo=page.getByRole('dialog').getByRole('img');
  await expect(photo).toHaveJSProperty('naturalWidth',1);
  expect(imageRequests).toBe(1);
  await page.getByRole('button',{name:'ปิด',exact:true}).click();
  await expect(photo).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:resolve(screenshotDirectory,`admin-access-standalone-${testInfo.project.name}.png`),fullPage:true});
});

test('standalone least-privilege role administrator opens role management without report or media access', async ({page}) => {
  let active=false, overviewCalls=0, rolePurpose='',promptCount=0;
  await page.route('**/api/social/config',r=>r.fulfill({json:{socialAppEnabled:true,moderationToolsEnabled:true,accountModerationEnabled:false,adminAccessStandaloneEnabled:true}}));
  await page.route('**/api/admin/**',async r=>{
    const url=new URL(r.request().url());
    if(url.pathname==='/api/admin/session'){
      if(r.request().method()==='POST')active=true;
      return r.fulfill({json:{authentication:'cloudflare_access',authenticated:active,csrfToken:'local-role-admin-challenge'}});
    }
    expect(active).toBe(true);
    if(url.pathname==='/api/admin/capabilities')return r.fulfill({json:{canReviewReports:false,canReviewMedia:false,canReviewEligibility:false,canInspectMembers:false,canManageRoles:true,canModerateAccounts:false}});
    if(url.pathname==='/api/admin/overview'){overviewCalls+=1;return r.fulfill({status:403,json:{message:'Role administrator cannot inspect moderation overview'}});}
    if(url.pathname==='/api/admin/roles'){
      rolePurpose=decodeURIComponent(r.request().headers()['x-moderation-purpose']||'');
      return r.fulfill({json:{grants:[],events:[]}});
    }
    return r.fulfill({status:404,json:{message:'Not a local role-admin fixture route'}});
  });
  page.on('dialog',async dialog=>{promptCount+=1;await dialog.dismiss();});
  await page.goto('/app/moderation.html');
  await expect(page.locator('#moderation-status')).toContainText('โหลดข้อมูลเรียบร้อยแล้ว');
  await expect(page.getByRole('button',{name:'สิทธิ์ผู้ดูแล'})).toBeVisible();
  await expect(page.getByRole('button',{name:'รายงานผู้ใช้'})).toBeHidden();
  await expect(page.getByRole('button',{name:'รอตรวจ'})).toBeHidden();
  await expect(page.getByRole('button',{name:'ให้สิทธิ์ที่มีวันหมดอายุ'})).toBeVisible();
  expect(overviewCalls).toBe(0);
  expect(rolePurpose).toBe('');
  expect(promptCount).toBe(0);
});

test("admin opens routine queues and photos without prompts; general approval is one click", async ({ page }, testInfo) => {
  const decisions = [], routineAccess=[]; let promptCount=0, imageRequests=0;
  await page.route('**/api/social/moderation/media/media-1',r=>{
    imageRequests++;
    expect(r.request().resourceType()).toBe('image');
    return imageRequests===1?r.fulfill({status:503,json:{message:'Isolated temporary photo failure'}}):r.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOon3AAAANhAdAA+3YLAAAAAElFTkSuQmCC','base64')});
  });
  page.on("request", request=>{if(request.url().includes("/api/social/moderation/") && request.method()==="GET")routineAccess.push(request.headers()); if(request.url().endsWith("/api/social/moderation/media") && request.method()==="POST")decisions.push(request.postDataJSON());});
  page.on("dialog",async dialog=>{promptCount+=1; if(dialog.message().includes("บันทึกเหตุผลการตัดสินใจ"))await dialog.accept("จัดเป็นเนื้อหาละเอียดอ่อนสำหรับการทดสอบ");else await dialog.dismiss();});
  await page.goto("/app/moderation.html");
  await expect(page).toHaveTitle("ศูนย์ดูแลสื่อ · ChatGun");
  await expect(page.locator("#moderation-stats")).toContainText("รายงานผู้ใช้");
  await expect(page.getByLabel("วัตถุประสงค์เฉพาะกรณี")).toHaveCount(0);
  expect(overviewRequests).toHaveLength(1);
  expect(overviewRequests[0]["x-moderation-purpose"]).toBeUndefined();
  await expect(page.locator("#moderation-stats")).toContainText("สื่อรอตรวจ");
  await expect(page.getByText("สรุปภาระงานย้อนหลัง 24 ชั่วโมง")).toBeVisible();
  await expect(page.getByText(/ทุกวัน 19:00–22:00 น. Asia\/Bangkok/)).toBeVisible();
  await expect(page.getByText(/ระบบยังรับรายงานตลอด 24 ชั่วโมง/)).toBeVisible();
  await expect(page.getByText("รายการเข้าใหม่")).toBeVisible();
  await page.getByRole("button", { name: "งานด่วน" }).click();
  await expect(page.locator("#moderation-results .moderation-card").first()).toContainText("รายงานสื่อ");
  await expect(page.locator("#moderation-results").getByText("วิกฤต", { exact: true })).toHaveCount(2);
  await page.getByRole("button", { name: "รายงานผู้ใช้" }).click();
  await expect(page.getByText("มีข้อความข่มขู่ที่ต้องประเมิน")).toBeVisible();
  await page.getByRole("button", { name: "รอตรวจ" }).click();
  await expect(page.getByText("<img src=x onerror=alert(1)>")).toBeVisible();
  await expect(page.locator("#moderation-results img")).toHaveCount(0);
  expect(imageRequests).toBe(0);
  await page.getByRole("button", { name: "เปิดรูปในพื้นที่ตรวจสอบ" }).click();
  const dialog=page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText("ไม่สามารถเปิดรูปภาพได้");
  await dialog.getByRole("button",{name:"ลองโหลดรูปอีกครั้ง"}).click();
  await expect(dialog.getByRole("img")).toHaveJSProperty("naturalWidth",1);
  expect(imageRequests).toBe(2);
  await page.getByRole("button", { name: "ปิด", exact: true }).click();
  await expect(dialog.getByRole("img")).toHaveCount(0);
  expect(promptCount).toBe(0);
  expect(routineAccess.every(h=>h["x-moderation-purpose"]===undefined)).toBe(true);
  const originalCard = await page.locator('[data-media="media-1"]').elementHandle();
  await page.getByLabel("หมวดหมู่ของ media-1").selectOption("general");
  await page.getByRole("button", { name: "อนุมัติ", exact: true }).click();
  await expect.poll(()=>decisions.length).toBe(1);
  expect(decisions[0]).toEqual({id:"media-1",status:"released",category:"general",revision:0});
  expect(promptCount).toBe(0);
  // The action refreshes by replacing the card. Do not change a stale select before that refresh finishes.
  await page.waitForFunction(card => !card.isConnected, originalCard);
  await expect(page.locator("#moderation-status")).toContainText("โหลดข้อมูลเรียบร้อยแล้ว");
  await page.getByLabel("หมวดหมู่ของ media-1").selectOption("sensitive");
  await expect(page.getByLabel("หมวดหมู่ของ media-1")).toHaveValue("sensitive");
  await page.getByRole("button", { name: "อนุมัติ", exact: true }).click();
  await expect.poll(() => decisions.length).toBe(2);
  expect(promptCount).toBe(1);
  expect(decisions[1]).toEqual({ id: "media-1", status: "released", category: "sensitive", reason: "จัดเป็นเนื้อหาละเอียดอ่อนสำหรับการทดสอบ", revision: 0 });
  await page.screenshot({ path: resolve(screenshotDirectory, testInfo.project.name.includes("mobile") ? "moderation-mobile.png" : "moderation-desktop.png"), fullPage: true });
});


test("private chat photo keeps case-specific authorization and displays a decoded image",async({page})=>{
  let purpose='',requests=0,prompts=0;
  await page.route('**/api/social/moderation/media?**',r=>r.fulfill({json:{media:[{media_id:'private-photo',status:'pending',media_purpose:'chat',revision:0,created_at:1790000000,content_type:'image/png',byte_size:69}],hasMore:false}}));
  await page.route('**/api/social/moderation/media/private-photo',r=>{
    requests++;
    purpose=decodeURIComponent(r.request().headers()['x-moderation-purpose']||'');
    expect(r.request().resourceType()).toBe('fetch');
    return r.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOon3AAAANhAdAA+3YLAAAAAElFTkSuQmCC','base64')});
  });
  page.on('dialog',async d=>{prompts++;await d.accept('Specific isolated private evidence review');});
  await page.goto('/app/moderation.html');
  await expect(page.locator('#moderation-status')).toContainText('โหลดข้อมูลเรียบร้อยแล้ว');
  await page.getByRole('button',{name:'รอตรวจ',exact:true}).click();
  await expect(page.getByRole('button',{name:'เปิดรูปในพื้นที่ตรวจสอบ'})).toBeVisible();
  expect(requests).toBe(0);
  await page.getByRole('button',{name:'เปิดรูปในพื้นที่ตรวจสอบ'}).click();
  const image=page.getByRole('dialog').getByRole('img');
  await expect(image).toHaveJSProperty('naturalWidth',1);
  expect(purpose).toBe('Specific isolated private evidence review');
  expect(prompts).toBe(1);
  expect(requests).toBe(1);
  await page.getByRole('button',{name:'ปิด',exact:true}).click();
  await expect(image).toHaveCount(0);
});
