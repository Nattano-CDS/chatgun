"use strict";

const $ = (selector, root = document) => root.querySelector(selector);
const state = { view: "overview", page: 1, hasMore: false };
const labels = {
  general: "ทั่วไป", sensitive: "ละเอียดอ่อน", prohibited: "ต้องห้าม",
  pending: "รอตรวจ", released: "อนุมัติแล้ว", rejected: "ปฏิเสธแล้ว",
  critical: "วิกฤต", high: "สูง", medium: "ปานกลาง", low: "ปกติ",
};
const severityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
function adminPath(path) { return state.standalone ? path.replace(/^\/api\/social\/moderation\//u, '/api/admin/') : path; }

function cookie(name) {
  return document.cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1) || "";
}

function exceptionalPurpose() {
  const value = prompt("ระบุเหตุผลในการเปิดหลักฐานข้อความส่วนตัว (อย่างน้อย 10 ตัวอักษร)")?.trim() || "";
  if (value.length < 10) throw new Error("ต้องระบุเหตุผลเฉพาะกรณีก่อนเปิดหลักฐานข้อความส่วนตัว");
  return value.slice(0, 300);
}

async function api(path, options = {}) {
  const method = options.method || "GET";
  const headers = { accept: "application/json", ...(options.headers || {}) };
  let body;
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(options.body);
  }
  if (method !== "GET" && method !== "HEAD") headers["x-csrf-token"] = decodeURIComponent(cookie("__Host-cg_csrf"));
  if (state.standalone && method !== 'GET' && method !== 'HEAD') headers['x-cg-admin-csrf'] = state.adminCsrf || '';
  const response = await fetch(adminPath(path), { credentials: "same-origin", ...options, method, headers, ...(body ? { body } : {}) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || payload.error || "ไม่สามารถดำเนินการได้");
  return payload;
}

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined && text !== null) element.textContent = String(text);
  if (className) element.className = className;
  return element;
}

function button(text, action, value, className = "secondary") {
  const element = node("button", text, className);
  element.type = "button";
  element.dataset.action = action;
  if (value !== undefined) element.dataset.value = value;
  return element;
}

function badge(value) {
  return node("span", labels[value] || value || "ยังไม่จัดหมวด", `moderation-badge ${value || "unset"}`);
}

function severityFor(reason, status = "pending") {
  if (status === "escalated" || ["threat", "ncii", "minor_safety", "child_safety"].includes(reason)) return "critical";
  if (["violence", "privacy", "sexual_content"].includes(reason)) return "high";
  if (["harassment", "impersonation"].includes(reason)) return "medium";
  return "low";
}

function ageText(createdAt) {
  const seconds = Math.max(0, Math.floor(Date.now() / 1000) - Number(createdAt || 0));
  if (seconds >= 86400) return `เปิดมา ${Math.floor(seconds / 86400).toLocaleString("th-TH")} วัน`;
  if (seconds >= 3600) return `เปิดมา ${Math.floor(seconds / 3600).toLocaleString("th-TH")} ชั่วโมง`;
  return `เปิดมา ${Math.max(1, Math.floor(seconds / 60)).toLocaleString("th-TH")} นาที`;
}

function applySeverity(card, reason, status) {
  const severity = severityFor(reason, status);
  card.classList.add(severity);
  card.dataset.severity = severity;
  return severity;
}

function setStatus(text, error = false) {
  const status = $("#moderation-status");
  status.textContent = text;
  status.classList.toggle("error", error);
  $("#moderation-retry").hidden=!error;
}

function cardHeader(title, detail, status, category) {
  const header = node("header");
  const heading = node("div");
  heading.append(node("strong", title), node("small", detail));
  const badges = node("div", null, "moderation-badges");
  if (status) badges.append(badge(status));
  if (category) badges.append(badge(category));
  header.append(heading, badges);
  return header;
}

function empty(text) {
  const results = $("#moderation-results");
  results.replaceChildren(node("p", text, "empty panel"));
}

function decisionControls(item) {
  const wrap = node("div", null, "moderation-decision");
  const label = node("label", "หมวดหมู่");
  const select = node("select");
  select.setAttribute("aria-label", `หมวดหมู่ของ ${item.media_id}`);
  for (const [value, text] of [["general", "ทั่วไป"], ["sensitive", "ละเอียดอ่อน"], ["prohibited", "ต้องห้าม"]]) {
    const option = node("option", text); option.value = value;
    if ((item.category || "general") === value) option.selected = true;
    select.append(option);
  }
  label.append(select);
  const actions = node("div", null, "dialog-actions");
  actions.append(button("อนุมัติ", "media", "released", "primary"), button("ปฏิเสธและจำกัดการเข้าถึง", "media", "rejected", "danger"));
  wrap.append(label, actions);
  return wrap;
}

function renderMedia(items) {
  const results = $("#moderation-results");
  results.replaceChildren();
  if (!items.length) return empty("ไม่มีรูปภาพในรายการนี้");
  for (const item of items) {
    const card = node("article", null, "moderation-card");
    card.dataset.media = item.media_id;
    card.dataset.revision = String(item.revision);
    const severity = item.report_count > 0 ? "high" : "low";
    card.classList.add(severity); card.dataset.severity = severity;
    card.append(
      cardHeader(`${item.media_purpose} · ${item.owner_name || "ไม่แสดงชื่อ"}`, new Date(Number(item.created_at) * 1000).toLocaleString("th-TH"), item.status, item.category),
      badge(severity),
      node("p", `ชนิด ${item.content_type} · ${Number(item.byte_size).toLocaleString("th-TH")} ไบต์ · รายงานที่เปิดอยู่ ${Number(item.report_count || 0)} · ${ageText(item.created_at)}`),
    );
    const view = button("เปิดรูปในพื้นที่ตรวจสอบ", "media-view");
    view.dataset.value = item.media_id;
    view.dataset.mediaPurpose = item.media_purpose;
    card.append(view, decisionControls(item));
    results.append(card);
  }
}

function renderStats(counts = {}) {
  const stats = $("#moderation-stats");
  stats.replaceChildren();
  for (const [key, text] of [["members", "สมาชิกจริง"], ["activeMembers", "บัญชีที่เปิดใช้งาน"], ["critical", "วิกฤต"], ["high", "สูง"], ["pending", "สื่อรอตรวจ"], ["userReports", "รายงานผู้ใช้"], ["mediaReports", "รายงานสื่อ"], ["appeals", "อุทธรณ์"], ["deletionRequests", "คำขอลบบัญชี"], ["availableInvitations", "คำเชิญที่ยังใช้ได้"]]) {
    const card = node("article", null, "moderation-stat");
    card.append(node("strong", Number(counts[key] || 0).toLocaleString("th-TH")), node("span", text));
    stats.append(card);
  }
}

function renderDaily(daily = {}, cleanup = {}) {
  const section = $("#moderation-daily");
  section.replaceChildren(node("h2", "สรุปภาระงานย้อนหลัง 24 ชั่วโมง"));
  const grid = node("div", null, "moderation-daily-grid");
  const oldest = daily.oldestOpenAt ? ageText(daily.oldestOpenAt) : "ไม่มีงานเปิด";
  for (const [value, text] of [
    [daily.newLast24Hours || 0, "รายการเข้าใหม่"],
    [daily.resolvedLast24Hours || 0, "รายการที่ดำเนินการแล้ว"],
    [oldest, "รายการเปิดที่เก่าที่สุด"],
    [cleanup.pending || 0, "สื่อรอลบจาก R2"],
  ]) {
    const item = node("div"); item.append(node("strong", value), node("span", text)); grid.append(item);
  }
  section.append(grid);
  if (Number(cleanup.exhausted || 0) > 0) section.append(node("p", `ต้องหยุดการเผยแพร่สื่อ: คิวลบล้มเหลวถาวร ${Number(cleanup.exhausted).toLocaleString("th-TH")} รายการ`, "error"));
}

function renderCoverage(coverage = {}) {
  const section = $("#moderation-daily");
  const state = coverage.isOpen ? "อยู่ในช่วงดูแล" : "อยู่นอกช่วงดูแล";
  const detail = `ทุกวัน ${coverage.start || "19:00"}–${coverage.end || "22:00"} น. ${coverage.timezone || "Asia/Bangkok"} (${Number(coverage.weeklyHours || 21).toLocaleString("th-TH")} ชั่วโมง/สัปดาห์)`;
  section.prepend(
    node("p", `${state} · ${detail}`, `moderation-coverage ${coverage.isOpen ? "open" : "closed"}`),
    node("p", coverage.isOpen ? "ตรวจงานวิกฤตและความรุนแรงสูงก่อน" : "ระบบยังรับรายงานตลอด 24 ชั่วโมงและจัดคิวไว้ แต่ไม่รับประกันการตอบกลับทันทีนอกช่วงดูแล", "moderation-coverage-note"),
  );
}

function renderUserReports(reports) {
  const results = $("#moderation-results"); results.replaceChildren();
  if (!reports.length) return empty("ไม่มีรายงานผู้ใช้ที่รอดำเนินการ");
  for (const report of reports) {
    const card = node("article", null, "moderation-card"); card.dataset.userReport = report.id;card.dataset.revision=String(report.revision||0);
    const severity = applySeverity(card, report.reason_code || report.category, report.status);
    card.append(
      cardHeader(`${report.reason_code || report.category} · ${report.subject_name || "ไม่แสดงชื่อ"}`, new Date(Number(report.created_at) * 1000).toLocaleString("th-TH"), report.status),
      badge(severity), node("p", report.details), node("small", ageText(report.created_at)),
    );
    const actions = node("div", null, "dialog-actions");
    actions.append(button("ตรวจแล้ว", "user-report", "reviewed"), button("ยกระดับ", "user-report", "escalated", "danger"), button("ปิดรายงาน", "user-report", "closed"));
    if(state.accountOps)actions.append(button("ระงับสิทธิ์ Beta", "account-suspend", report.id, "danger"));
    card.append(actions); results.append(card);
  }
}

function renderMediaReports(reports) {
  const results = $("#moderation-results"); results.replaceChildren();
  if (!reports.length) return empty("ไม่มีรายงานสื่อที่รอดำเนินการ");
  for (const report of reports) {
    const card = node("article", null, "moderation-card"); card.dataset.mediaReport = report.id;card.dataset.revision=String(report.revision||0);
    const severity = applySeverity(card, report.reason_code, report.status);
    card.append(cardHeader(`${report.reason_code} · ${report.media_purpose}`, new Date(Number(report.created_at) * 1000).toLocaleString("th-TH"), report.status, report.category), badge(severity), node("p", report.details), node("small", ageText(report.created_at)));
    const actions = node("div", null, "dialog-actions");
    actions.append(button("ตรวจแล้ว", "media-report", "reviewed"), button("ส่งต่อ", "media-report", "escalated"), button("ปิดรายงาน", "media-report", "closed"));
    card.append(actions); results.append(card);
  }
}

function renderAppeals(appeals) {
  const results = $("#moderation-results"); results.replaceChildren();
  if (!appeals.length) return empty("ไม่มีคำอุทธรณ์ที่รอตรวจสอบ");
  for (const appeal of appeals) {
    const card = node("article", null, "moderation-card");
    card.classList.add("medium"); card.dataset.severity = "medium";
    card.dataset.appeal = appeal.id; card.dataset.revision = String(appeal.revision);
    card.append(cardHeader(`อุทธรณ์สื่อ ${appeal.media_id}`, new Date(Number(appeal.created_at) * 1000).toLocaleString("th-TH"), appeal.status, appeal.category), badge("medium"), node("p", appeal.reason), node("small", ageText(appeal.created_at)));
    const category = node("select"); category.setAttribute("aria-label", `หมวดหมู่หลังอนุมัติอุทธรณ์ ${appeal.id}`);
    for (const [value, text] of [["general", "ทั่วไป"], ["sensitive", "ละเอียดอ่อน"]]) { const option = node("option", text); option.value = value; category.append(option); }
    const actions = node("div", null, "dialog-actions"); actions.append(button("อนุมัติอุทธรณ์", "appeal", "granted", "primary"), button("ยืนยันคำตัดสินเดิม", "appeal", "denied", "danger"));
    if(itemConflict(appeal)){actions.querySelectorAll('button').forEach(b=>b.disabled=true);card.append(node('p','คุณเป็นผู้ตัดสินเดิม ต้องให้ผู้ตรวจคนอื่นพิจารณาอุทธรณ์นี้','error'));}
    card.append(category, actions); results.append(card);
  }
}
function itemConflict(item){return item.reviewer_conflict===1||item.reviewer_conflict===true;}

function renderPriority({ userReports = [], mediaReports = [], appeals = [], media = [] }) {
  const results = $("#moderation-results"); results.replaceChildren();
  const items = [
    ...userReports.map((item) => ({ view:'user-reports',kind: "รายงานผู้ใช้", reason: item.reason_code || item.category, status: item.status, created_at: item.created_at, title: item.subject_name || "ไม่แสดงชื่อ", detail: item.details })),
    ...mediaReports.map((item) => ({ kind: "รายงานสื่อ", reason: item.reason_code, status: item.status, created_at: item.created_at, title: item.media_purpose, detail: item.details })),
    ...appeals.map((item) => ({ kind: "คำอุทธรณ์", reason: "appeal", status: item.status, created_at: item.created_at, title: item.media_id, detail: item.reason, fixedSeverity: "medium" })),
    ...media.map((item) => ({ kind: "สื่อรอตรวจ", reason: item.report_count > 0 ? "privacy" : "pending", status: item.status, created_at: item.created_at, title: item.media_purpose, detail: `รายงานที่เปิดอยู่ ${Number(item.report_count || 0)}`, fixedSeverity: item.report_count > 0 ? "high" : "low" })),
  ].map((item) => ({ ...item, severity: item.fixedSeverity || severityFor(item.reason, item.status) }))
    .sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity] || Number(a.created_at) - Number(b.created_at));
  if (!items.length) return empty("ไม่มีงานเปิดในคิวรวม");
  for (const item of items) {
    const card = node("article", null, `moderation-card ${item.severity}`);
    card.append(cardHeader(`${item.kind} · ${item.title}`, new Date(Number(item.created_at) * 1000).toLocaleString("th-TH")), badge(item.severity), node("p", item.detail), node("small", ageText(item.created_at)));
    const open=button('เปิดคิวเพื่อดำเนินการ','open-queue',item.view||(item.kind==='รายงานสื่อ'?'media-reports':item.kind==='คำอุทธรณ์'?'appeals':'pending'));card.append(open);results.append(card);
  }
}

function renderAudit(events,accessEvents=[]) {
  const results = $("#moderation-results"); results.replaceChildren();
  if (!events.length&&!accessEvents.length) return empty("ยังไม่มีประวัติการตัดสินใจหรือการเข้าถึง");
  for (const event of events) {
    const card = node("article", null, "moderation-card audit-card");
    card.append(cardHeader(`${labels[event.action] || event.action} · ${labels[event.category] || event.category}`, new Date(Number(event.created_at) * 1000).toLocaleString("th-TH"), event.action, event.category), node("p", event.reason), node("small", `สื่อ ${event.media_id} · รุ่น ${event.revision}`));
    results.append(card);
  }
  for(const event of accessEvents){const card=node('article',null,'moderation-card audit-card');card.append(cardHeader('การเข้าถึง · '+event.action,new Date(Number(event.created_at)*1000).toLocaleString('th-TH')),node('p',event.purpose));results.append(card);}
}

function renderAccountOperations(items,view){
  const results=$("#moderation-results");results.replaceChildren();
  if(!items.length)return empty("ไม่มีรายการสิทธิ์ Beta ในคิวนี้");
  for(const item of items){
    const card=node('article',null,'moderation-card');card.dataset.accountItem=item.id;card.dataset.revision=String(item.revision||0);
    card.append(cardHeader(item.subject_name||'สิทธิ์ Beta',new Date(item.created_at*1000).toLocaleString('th-TH'),item.status||item.action),node('p',item.reason));
    if(item.reviewer_conflict){card.dataset.conflict='true';card.append(node('p','คุณเป็นผู้ตัดสินเดิม จึงไม่สามารถตัดสินคำอุทธรณ์นี้ได้ ต้องให้ผู้ตรวจคนอื่นพิจารณา','error'));}
    const actions=node('div',null,'dialog-actions');
    if(view==='account-restrictions'&&item.status==='active')actions.append(button('คืนสิทธิ์ Beta','account-lift',item.id));
    if(view==='account-appeals')actions.append(button('คืนสิทธิ์ตามอุทธรณ์','account-appeal','lifted'),button('ยืนยันการระงับ','account-appeal','upheld','danger'));
    if(view==='account-appeals'&&item.reviewer_conflict)actions.querySelectorAll('button').forEach(control=>{control.disabled=true;});
    card.append(actions);results.append(card);
  }
}

function renderManualRetention(payload){
  const results=$('#moderation-results');results.replaceChildren();
  state.cleanupPreview=payload;
  const panel=node('article',null,'panel');
  panel.append(node('h2','ล้างข้อมูลหมดอายุด้วยตนเอง'),node('p','ระบบไม่เรียกใช้ Cron หรือส่งการแจ้งเตือน การกดล้างจะดำเนินการเฉพาะข้อมูลที่หมดอายุตามนโยบาย หรือไฟล์ที่เข้าสู่คิวลบแล้ว ไม่ลบบัญชีหรือรูปที่ยังใช้งานอยู่'));
  const updated=new Date(payload.cutoff*1000).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'});
  panel.append(node('p','ตรวจล่าสุด: '+updated+' น. (เวลาไทย) · ยืนยันภายใน 5 นาที'));
  const table=node('div',null,'moderation-daily-grid');
  const labels={closedEligibilityReviews:'ผลทบทวนที่หมดอายุ',administrationAccessEvents:'บันทึกแอดมินหมดอายุ',accountSafetyNotifications:'ข้อความแจ้งความปลอดภัยหมดอายุ',oauthFlows:'OAuth หมดอายุ',betaInvitations:'คำเชิญหมดอายุ',sessions:'เซสชันหมดอายุ/เพิกถอน',rateLimits:'ข้อมูลจำกัดคำขอหมดอายุ',otpChallenges:'OTP หมดอายุ',authEvidence:'หลักฐานการยืนยันหมดอายุ',deletionRequests:'คำขอลบบัญชีหมดอายุ',deletionReceipts:'ใบรับการลบหมดอายุ',stalePresence:'ข้อมูลตำแหน่งหมดอายุ',expiredOnlineLeases:'สถานะออนไลน์หมดอายุ',revokedAgeAssurance:'หลักฐานอายุที่เพิกถอนและไม่มีการอ้างอิง',completedMediaQueue:'ประวัติคิวลบหมดอายุ',expiredAdminSessions:'เซสชันแอดมินหมดอายุ'};
  for(const [key,value] of Object.entries(payload.privacy||{})){
    const item=node('div');item.append(node('strong',Number(value).toLocaleString('th-TH')),node('span',labels[key]||key));table.append(item);
  }
  panel.append(node('h3','ข้อมูลหมดอายุในรอบนี้: '+payload.privacyCount),table);
  const privacy=button('ล้างข้อมูลหมดอายุรอบนี้','manual-retention','privacy','danger');privacy.disabled=!payload.privacyCount;
  panel.append(privacy,node('h3','ไฟล์เข้าคิวลบ: '+payload.pending),node('p','พร้อมลบรอบนี้ '+payload.mediaCount+' ไฟล์ · ไม่สำเร็จถาวร '+payload.exhausted+' ไฟล์'));
  const media=button('ลบไฟล์ที่พร้อมลบรอบนี้','manual-retention','media','danger');media.disabled=!payload.mediaCount;panel.append(media,button('ตรวจรายการใหม่','manual-retention-refresh'));
  if(payload.exhausted)panel.append(node('p','มีไฟล์ลบไม่สำเร็จถาวร ให้ตรวจสอบกับผู้ดูแลพื้นที่จัดเก็บ ห้ามลบไฟล์ที่ยังใช้งานโดยตรง','error'));
  results.append(panel);
}

async function load(view = state.view) {
  const previousView=state.view;
  state.view = view; setStatus("กำลังโหลด…");
  document.querySelectorAll("[data-load]").forEach((item) => item.classList.toggle("active", item.dataset.load === view));
  $("#moderation-stats").hidden = view !== "overview";
  $("#moderation-daily").hidden = view !== "overview";
  const mediaView=["pending", "approved", "sensitive", "rejected"].includes(view),caseView=['user-reports','media-reports','appeals','eligibility'].includes(view);
  $("#moderation-filters").hidden = !mediaView&&!caseView&&view!=='members';
  $('#moderation-search').closest('label').hidden=view==='eligibility';
  $("#moderation-category").closest('label').hidden=!mediaView;
  $("#moderation-case-status-label").hidden=!caseView;
  if(caseView&&previousView!==view){const choices=view==='eligibility'?[['pending','รอทบทวน'],['withdrawn','ถอนคำขอ'],['upheld','คงข้อจำกัด'],['deferred','รอแนวทางอนุมัติ']]:view==='appeals'?[['pending','รอดำเนินการ'],['granted','อนุมัติ'],['denied','ยืนยันคำตัดสินเดิม'],['withdrawn','ถอนคำอุทธรณ์']]:[['pending','รอดำเนินการ'],['escalated','ยกระดับ'],['reviewed','ตรวจแล้ว'],['closed','ปิดรายการ']];$('#moderation-case-status').replaceChildren(...choices.map(([value,label])=>{const el=node('option',label);el.value=value;return el;}));}
  $("#moderation-pagination").hidden = !mediaView&&!caseView&&!['audit','eligibility','members','deletions'].includes(view)&&!view.startsWith('account-');
  const caseQuery=new URLSearchParams({page:String(state.page),status:$('#moderation-case-status').value||'pending',q:$('#moderation-search').value.trim()});
  let payload;
  if (view === "overview") { payload = await api("/api/social/moderation/overview", { routine: true }); renderStats(payload.counts); renderDaily(payload.daily, payload.cleanup); renderCoverage(payload.coverage); empty("เลือกงานด่วนหรือคิวด้านบนเพื่อเริ่มตรวจสอบ"); }
  else if (view === "priority") {
    const [userReports, mediaReports, appeals, media] = await Promise.all([
      api("/api/social/moderation/reports?status=pending"), api("/api/social/moderation/media-reports?status=pending"),
      api("/api/social/moderation/appeals?status=pending"), api("/api/social/moderation/media?status=pending&page=1"),
    ]);
    payload = {}; renderPriority({ userReports: userReports.reports || [], mediaReports: mediaReports.reports || [], appeals: appeals.appeals || [], media: media.media || [] });
  }
  else if (["pending", "approved", "sensitive", "rejected"].includes(view)) {
    const status = view === "approved" || view === "sensitive" ? "approved" : view;
    const category = view === "sensitive" ? "sensitive" : $("#moderation-category").value;
    const query = new URLSearchParams({ status, category, q: $("#moderation-search").value.trim(), page: String(state.page) });
    payload = await api(`/api/social/moderation/media?${query}`); renderMedia(payload.media || []);
  } else if (view === "user-reports") { payload = await api('/api/social/moderation/reports?'+caseQuery); renderUserReports(payload.reports || []); }
  else if (view === "media-reports") { payload = await api('/api/social/moderation/media-reports?'+caseQuery); renderMediaReports(payload.reports || []); }
  else if (view === "appeals") { payload = await api('/api/social/moderation/appeals?'+caseQuery); renderAppeals(payload.appeals || []); }
  else if (view === "audit") { payload = await api(`/api/social/moderation/audit?page=${state.page}`); renderAudit(payload.events || [],payload.accessEvents||[]); }
  else if(view==='eligibility'){
    payload=await api('/api/social/moderation/eligibility?'+caseQuery);
    const results=$('#moderation-results');results.replaceChildren();
    results.append(node('p','คิวนี้คงข้อจำกัดไว้เท่านั้น ไม่อนุญาตให้ปลดล็อกผู้เยาว์หรือรับเอกสารยืนยันตัวตน'));
    for(const item of payload.items||[]){const card=node('article',undefined,'panel');card.dataset.eligibility=item.id;card.dataset.revision=item.revision;
      card.append(node('h3','คำขอ '+item.id),node('p',item.reason),node('p','สถานะ: '+item.status));
      if(item.decision_reason)card.append(node('p','เหตุผลการตัดสิน: '+item.decision_reason));
      if(item.status==='pending')card.append(button('คงข้อจำกัด','eligibility','upheld'),button('รอแนวทางอนุมัติ','eligibility','deferred'));results.append(card);
    }
    if(!payload.items?.length)results.append(node('p','ไม่มีคำขอรอพิจารณา'));
  }
  else if(['members','deletions'].includes(view)){
    payload=await api('/api/social/moderation/members?view='+view+'&page='+state.page+'&q='+encodeURIComponent($('#moderation-search').value.trim()));
    const results=$('#moderation-results');results.replaceChildren(node('p','คิวอ่านอย่างเดียว ไม่มีปุ่มลบบัญชีหรือให้สิทธิ์โดยข้ามการยืนยันตัวตน'));
    for(const item of payload.items||[]){const card=node('article',undefined,'panel');card.append(node('h3',item.id||item.request_id));
      if(view==='members')card.append(node('p',`สถานะ: ${item.status} / ${item.account_state} · Beta: ${item.beta_status||'ไม่มี'} · จำกัดบัญชี: ${item.restricted?'ใช่':'ไม่'} · รอทบทวนอายุ: ${item.age_review_required?'ใช่':'ไม่'}`));
      else card.append(node('p',`สถานะ: ${item.status} · หมดอายุ ${new Date(item.expires_at*1000).toLocaleString('th-TH')}`));results.append(card);
    }
    if(!payload.items?.length)results.append(node('p','ไม่มีรายการ'));
  }
  else if(view==='manual-retention'){payload=await api('/api/social/moderation/manual-retention',{routine:true});renderManualRetention(payload);}
  else if(view==='roles'){
    payload=await api('/api/social/moderation/roles');const results=$('#moderation-results');results.replaceChildren(node('p','การให้หรือถอนสิทธิ์ต้องยืนยันบัญชีเป้าหมาย เหตุผล และการเข้าสู่ระบบล่าสุด บัญชี Cloudflare ไม่ได้สร้างสิทธิ์ให้อัตโนมัติ'));
    results.append(button('ให้สิทธิ์ที่มีวันหมดอายุ','role-grant'));
    for(const grant of payload.grants||[]){const card=node('article',undefined,'panel');card.append(node('h3',grant.user_id),node('p',`${grant.role} · หมดอายุ ${new Date(grant.expires_at*1000).toLocaleString('th-TH')}`));if(!grant.revoked_at)card.append(button('ถอนสิทธิ์','role-revoke',grant.id));results.append(card);}
    for(const event of payload.events||[]){const card=node('article',undefined,'panel');card.append(node('h3',event.action+' · '+event.role),node('p',event.reason));results.append(card);}
  }
  else if(view.startsWith('account-')){const kind={'account-restrictions':'restrictions','account-appeals':'appeals','account-history':'history'}[view];payload=await api('/api/social/moderation/accounts?view='+kind+'&page='+state.page);renderAccountOperations(payload.items||[],view);}
  state.hasMore = Boolean(payload?.hasMore);
  $("#moderation-page").textContent = `หน้า ${state.page.toLocaleString("th-TH")}`;
  $("[data-page='previous']").disabled = state.page <= 1;
  $("[data-page='next']").disabled = !state.hasMore;
  setStatus("โหลดข้อมูลเรียบร้อยแล้ว");
}

// Keep routine images as same-origin native image requests. The production CSP
// intentionally does not allow blob: URLs and the browser can decode a stream
// without waiting for a separate fetch/blob copy to complete.
let activeMediaPreview;
function disposeMediaPreview() {
  const preview = activeMediaPreview;
  activeMediaPreview = undefined;
  if (!preview) return;
  clearTimeout(preview.timer);
  preview.controller.abort();
  preview.image.removeAttribute("src");
}

async function privateEvidenceImage(path, signal) {
  const headers = { "x-moderation-purpose": encodeURIComponent(exceptionalPurpose()) };
  const response = await fetch(path, { credentials: "same-origin", mode: "same-origin", redirect: "error", headers, signal });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.message || payload.error || "ไม่สามารถเปิดรูปภาพได้");
  }
  const blob = await response.blob();
  if (!["image/jpeg", "image/png", "image/webp"].includes(blob.type) || !blob.size || blob.size > 8 * 1024 * 1024) {
    throw new Error("ไฟล์รูปภาพไม่ถูกต้องหรือมีขนาดเกินกำหนด");
  }
  // The exceptional evidence path retains the required request header and
  // uses a bounded, temporary data URL allowed by the existing CSP.
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error("ยกเลิกการโหลดรูป"));
    const reader = new FileReader();
    const abort = () => reader.abort();
    signal.addEventListener("abort", abort, { once: true });
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reader.onabort = () => reject(new Error("ไม่สามารถอ่านรูปภาพได้"));
    reader.onloadend = () => signal.removeEventListener("abort", abort);
    reader.readAsDataURL(blob);
  });
}

async function showMedia(id, mediaPurpose) {
  const detail = $("#moderation-detail"), dialog = $("#moderation-dialog");
  disposeMediaPreview();
  const heading = node("h2", "ตรวจรูปภาพ");
  heading.id = "moderation-dialog-heading";
  const waiting = node("p", "กำลังโหลดรูปภาพ…");
  waiting.setAttribute("role", "status");
  detail.replaceChildren(heading, waiting);
  if (!dialog.open) dialog.showModal();
  const image = node("img");
  image.alt = "รูปภาพในพื้นที่ตรวจสอบที่มีการควบคุม";
  image.className = "moderation-media";
  image.referrerPolicy = "no-referrer";
  image.decoding = "async";
  image.draggable = false;
  const preview = { image, controller: new AbortController(), timer: null };
  activeMediaPreview = preview;
  const current = () => activeMediaPreview === preview && dialog.open;
  const fail = (message) => {
    if (!current()) return;
    disposeMediaPreview();
    const error = node("p", message, "error");
    error.setAttribute("role", "alert");
    const retry = button("ลองโหลดรูปอีกครั้ง", "media-view", id);
    retry.dataset.mediaPurpose = mediaPurpose || "";
    detail.replaceChildren(heading, error, retry);
  };
  image.addEventListener("load", () => {
    if (!current()) return;
    clearTimeout(preview.timer);
    if (!image.naturalWidth) return fail("ไม่สามารถแสดงรูปภาพนี้ได้ กรุณาลองใหม่");
    detail.replaceChildren(heading, image, node("p", "ห้ามบันทึกหรือเผยแพร่หลักฐานนอกกระบวนการดูแล", "moderation-warning"));
  }, { once: true });
  image.addEventListener("error", () => fail("ไม่สามารถเปิดรูปภาพได้ กรุณาลองใหม่หรือเข้าสู่ระบบผู้ดูแลอีกครั้ง"), { once: true });
  preview.timer = setTimeout(() => fail("โหลดรูปภาพนานเกินไป กรุณาลองใหม่"), 20000);
  const path = adminPath(`/api/social/moderation/media/${encodeURIComponent(id)}`);
  const privateEvidence = !["profile", "gallery"].includes(mediaPurpose);
  try {
    if (privateEvidence) {
      const url = await privateEvidenceImage(path, preview.controller.signal);
      if (current()) image.src = url;
    } else image.src = path; // Native same-origin stream; no blob URL or prefetch.
  } catch (error) { fail(error.message || "ไม่สามารถเปิดรูปภาพได้"); }
}
$("#moderation-dialog").addEventListener("close", () => {
  if (!$("#moderation-dialog").open) {
    disposeMediaPreview();
    $("#moderation-detail").replaceChildren();
  }
});

document.addEventListener("click", async (event) => {
  if (event.target.closest('#admin-access-logout')) {
    try { await api('/api/admin/session', { method: 'POST', routine: true, body: { action: 'logout' } }); state.adminCsrf = ''; location.assign('/cdn-cgi/access/logout'); }
    catch (error) { setStatus(error.message, true); }
    return;
  }
  if(event.target.closest('#moderation-retry')){try{await load();}catch(error){setStatus(error.message,true);}return;}
  const close = event.target.closest(".dialog-close");
  if (close) return close.closest("dialog").close();
  const loader = event.target.closest("[data-load]");
  if (loader) { state.page = 1; try { await load(loader.dataset.load); } catch (error) { setStatus(error.message, true); } return; }
  const pager = event.target.closest("[data-page]");
  if (pager) { state.page += pager.dataset.page === "next" ? 1 : -1; try { await load(); } catch (error) { setStatus(error.message, true); } return; }
  if (event.target.closest("#apply-filters")) { state.page = 1; try { await load(); } catch (error) { setStatus(error.message, true); } return; }
  const action = event.target.closest("[data-action]");
  if (!action) return;
  try {
    if(action.dataset.action==='manual-retention-refresh'){await load('manual-retention');return;}
    if(action.dataset.action==='manual-retention'){
      if(state.cleanupBusy)return;
      const p=state.cleanupPreview,kind=action.dataset.value,expectedCount=kind==='privacy'?p?.privacyCount:p?.mediaCount;
      if(!p||!expectedCount||!['privacy','media'].includes(kind))return;
      const confirmation=prompt('ยืนยันล้าง '+expectedCount+' รายการตามเงื่อนไขการหมดอายุในรอบนี้ การลบถาวรย้อนกลับไม่ได้ พิมพ์ DELETE EXPIRED เพื่อยืนยัน');
      if(confirmation!=='DELETE EXPIRED')return;
      state.cleanupBusy=true; action.disabled=true;
      try{const result=await api('/api/social/moderation/manual-retention',{method:'POST',routine:true,body:{kind,cutoff:p.cutoff,expectedCount,confirmation}});
        await load('manual-retention');setStatus('ดำเนินการแล้ว '+result.affected+' รายการ'+(result.failed?' · ล้มเหลว '+result.failed+' รายการ':''),Boolean(result.failed));}
      finally{state.cleanupBusy=false;action.disabled=false;}
      return;
    }
    if(['role-grant','role-revoke'].includes(action.dataset.action)){
      const reason=prompt('เหตุผลการเปลี่ยนสิทธิ์ (10–300 ตัวอักษร)');if(!reason||reason.trim().length<10)return;
      let body={action:'revoke',grantId:action.dataset.value,reason};
      if(action.dataset.action==='role-grant'){
        const userId=prompt('รหัสบัญชีภายในที่ตรวจสอบและได้รับอนุมัติแล้ว');if(!userId)return;
        const role=prompt('บทบาท: report_reviewer / safety_admin / moderation_admin / identity_reviewer');if(!role)return;
        const hours=Number(prompt('ระยะเวลาสิทธิ์เป็นชั่วโมง (1–2160)', '168'));if(!Number.isInteger(hours)||hours<1||hours>2160)throw Error('ระยะเวลาไม่ถูกต้อง');
        if(!confirm(`ยืนยันให้สิทธิ์ ${role} แก่บัญชี ${userId} เป็นเวลา ${hours} ชั่วโมง?`))return;
        body={action:'grant',userId:userId.trim(),role:role.trim(),expiresAt:Math.floor(Date.now()/1000)+hours*3600,reason};
      }else if(!confirm('ยืนยันถอนสิทธิ์รายการนี้หรือไม่?'))return;
      await api('/api/social/moderation/roles',{method:'POST',body});await load();return;
    }
    if(action.dataset.action==='eligibility'){
      const reason=prompt('บันทึกเหตุผล 10–300 ตัวอักษร (ไม่มีการปลดล็อกสิทธิ์อายุ)');if(!reason||reason.trim().length<10)return;
      const card=action.closest('[data-eligibility]');
      await api('/api/social/moderation/eligibility',{method:'POST',body:{id:card.dataset.eligibility,revision:Number(card.dataset.revision),action:action.dataset.value,reason}});await load();return;
    }
    if(action.dataset.action==='open-queue'){state.page=1;await load(action.dataset.value);return;}
    if(action.dataset.action.startsWith('account-')){
      const reason=prompt('บันทึกเหตุผลสำหรับการตัดสินสิทธิ์ Beta (อย่างน้อย 10 ตัวอักษร)');if(!reason||reason.trim().length<10)return;
      const card=action.closest('[data-account-item]');let body;
      if(action.dataset.action==='account-suspend')body={action:'suspend',reportId:action.dataset.value,reason};
      if(action.dataset.action==='account-lift')body={action:'lift',id:action.dataset.value,revision:Number(card.dataset.revision),reason};
      if(action.dataset.action==='account-appeal'){
        body={action:'resolve_appeal',id:card.dataset.accountItem,revision:Number(card.dataset.revision),decision:action.dataset.value,reason};
      }
      await api('/api/social/moderation/accounts',{method:'POST',body});await load();return;
    }
    if (action.dataset.action === "media-view") await showMedia(action.dataset.value, action.dataset.mediaPurpose);
    if (action.dataset.action === "media") {
      const card = action.closest("[data-media]");
      const category = card.querySelector("select").value;
      if ((category === "prohibited") !== (action.dataset.value === "rejected")) throw new Error("รูปต้องห้ามต้องถูกปฏิเสธ และรูปที่อนุมัติต้องเลือกทั่วไปหรือละเอียดอ่อน");
      const simpleApproval = action.dataset.value==="released" && category==="general" && ['profile','gallery'].includes(card.querySelector('[data-action="media-view"]').dataset.mediaPurpose);
      const reason = simpleApproval ? undefined : prompt("บันทึกเหตุผลการตัดสินใจ (จำเป็น)");
      if (!simpleApproval && !reason?.trim()) return;
      if (action.dataset.value === "rejected" && !confirm("ยืนยันการจำกัดการเข้าถึงและนำรูปเข้าสู่คิวลบหรือไม่")) return;
      await api("/api/social/moderation/media", { method: "POST", body: { id: card.dataset.media, status: action.dataset.value, category, reason, revision: Number(card.dataset.revision) } });
      await load();
    }
    if (action.dataset.action === "media-report") {
      const note = prompt("บันทึกเหตุผลการดำเนินการกับรายงาน (จำเป็น)"); if (!note?.trim()) return;
      const card=action.closest('[data-media-report]');await api("/api/social/moderation/media-reports", { method: "POST", body: { id: card.dataset.mediaReport,revision:Number(card.dataset.revision), status: action.dataset.value, note } }); await load();
    }
    if (action.dataset.action === "user-report") {
      const note = prompt("บันทึกเหตุผลการดำเนินการกับรายงานผู้ใช้ (จำเป็น)"); if (!note?.trim()) return;
      const card=action.closest('[data-user-report]');await api("/api/social/moderation/reports", { method: "POST", body: { id: card.dataset.userReport,revision:Number(card.dataset.revision), status: action.dataset.value, note } }); await load();
    }
    if (action.dataset.action === "appeal") {
      const card = action.closest("[data-appeal]"); const reason = prompt("บันทึกเหตุผลผลอุทธรณ์ (จำเป็น)"); if (!reason?.trim()) return;
      await api("/api/social/moderation/appeals", { method: "POST", body: { id: card.dataset.appeal, decision: action.dataset.value, category: card.querySelector("select").value, reason, revision: Number(card.dataset.revision) } }); await load();
    }
  } catch (error) { setStatus(error.message, true); }
});

async function initializeAdmin() {
 const c=await api('/api/social/config',{routine:true});
 state.standalone=c.adminAccessStandaloneEnabled===true;
 if(state.standalone){
   let session=await api('/api/admin/session',{routine:true});state.adminCsrf=session.csrfToken;
   if(!session.authenticated)session=await api('/api/admin/session',{method:'POST',routine:true,body:{action:'start'}});
   state.adminCsrf=session.csrfToken;$('#admin-access-logout').hidden=false;
 }
 state.accountOps=c.accountModerationEnabled===true;document.querySelectorAll('[data-account-ops]').forEach(el=>el.hidden=!state.accountOps);
 if(!c.moderationToolsEnabled){await load("overview");return;}
 const grants=await api('/api/social/moderation/capabilities',{routine:true});
 const canOpenOverview=grants.canReviewReports||grants.canReviewMedia;
 document.querySelector('[data-load="overview"]').hidden=!canOpenOverview;
 document.querySelector('[data-load="eligibility"]').hidden=!grants.canReviewEligibility;
 document.querySelector('[data-load="roles"]').hidden=!grants.canManageRoles;
 document.querySelector('[data-load="manual-retention"]').hidden=!grants.canRunManualRetention;
 for(const view of ['members','deletions'])document.querySelector(`[data-load="${view}"]`).hidden=!grants.canInspectMembers;
 state.accountOps=grants.canModerateAccounts;
 document.querySelectorAll('[data-load]').forEach(el=>{const view=el.dataset.load;if(view.startsWith('account-'))el.hidden=!grants.canModerateAccounts;else if(['priority','pending','approved','sensitive','rejected','appeals','audit'].includes(view))el.hidden=!grants.canReviewMedia;else if(['user-reports','media-reports'].includes(view))el.hidden=!grants.canReviewReports;});
 const initialView=canOpenOverview?'overview':grants.canManageRoles?'roles':grants.canInspectMembers?'members':grants.canReviewEligibility?'eligibility':null;
 if(!initialView)throw new Error('ไม่มีสิทธิ์: บัญชีนี้ไม่มีบทบาทผู้ดูแลที่อนุญาตให้เปิดส่วนงานใด');
 await load(initialView);
}
initializeAdmin().catch(error=>setStatus(error.message,true));
