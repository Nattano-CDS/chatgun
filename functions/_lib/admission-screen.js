// This is a closed, isolated 13+ admission-screening rehearsal. It is NOT an
// age-verification or parental-authorization service and must not admit accounts.
import { selfDeclaredAgeBand } from './age.js';
import { constantTimeEqual, hmac } from './crypto.js';
import { appendCookies, cookie, failure, json, parseCookies, readJson, requireSameOrigin } from './http.js';

const HOLD_COOKIE = '__Host-cg_admission_hold';
const HOLD_SECONDS = 900;
const ISOLATED_ENVIRONMENTS = new Set(['preview', 'uat', 'development', 'test']);
const enabled = value => String(value || '').trim().toLowerCase() === 'true';
const environment = env => String(env.DEPLOYMENT_ENVIRONMENT || '').trim().toLowerCase();

export function admissionScreeningEnabled(env) {
  return ISOLATED_ENVIRONMENTS.has(environment(env)) && enabled(env.PUBLIC_AGE_SCREENING_ENABLED);
}

// The 13+ model is not qualified for public registration yet. In Production
// this must fail closed even if NEW_ACCOUNT_REGISTRATION_ENABLED is accidentally
// enabled. The screening rehearsal also never creates accounts. Historical
// isolated test fixtures retain their explicit registration behavior.
export function publicRegistrationEnabled(env) {
  return environment(env) !== 'production'
    && !enabled(env.PUBLIC_AGE_SCREENING_ENABLED)
    && enabled(env.NEW_ACCOUNT_REGISTRATION_ENABLED);
}

export function admissionDecision(dateOfBirth, timestampMs = Date.now()) {
  const result = selfDeclaredAgeBand(dateOfBirth, timestampMs);
  if (!result.valid) return 'invalid_date';
  if (result.band === 'under_13') return 'under_minimum_age';
  if (result.band === '13_17' || result.band === '18_19') return 'guardian_review_required';
  return 'registration_not_open';
}

function holdMessage(origin, expires) {
  // Domain-separated MAC. The marker contains no identity, date, age band or
  // provider data. It only prevents immediate repeated screening on this browser.
  return `chatgun-admission-hold-v1:${origin}:${expires}`;
}

export async function admissionHoldValid(request, env, timestamp = Math.floor(Date.now() / 1000)) {
  const marker = parseCookies(request)[HOLD_COOKIE] || '';
  const match = /^(\d{1,12})\.([A-Za-z0-9_-]{43})$/u.exec(marker);
  if (!match || !env.RATE_LIMIT_PEPPER) return false;
  const expires = Number(match[1]);
  if (!Number.isSafeInteger(expires) || expires <= timestamp || expires > timestamp + HOLD_SECONDS) return false;
  const expected = await hmac(env.RATE_LIMIT_PEPPER, holdMessage(new URL(request.url).origin, expires));
  return constantTimeEqual(match[2], expected);
}

async function holdCookie(request, env, timestamp) {
  const expires = timestamp + HOLD_SECONDS;
  const mac = await hmac(env.RATE_LIMIT_PEPPER, holdMessage(new URL(request.url).origin, expires));
  return cookie(HOLD_COOKIE, `${expires}.${mac}`, HOLD_SECONDS, { httpOnly: true, sameSite: 'Strict' });
}

export async function screenAdmission(request, env, timestampMs = Date.now()) {
  requireSameOrigin(request);
  if (!admissionScreeningEnabled(env)) return failure('ยังไม่เปิดระบบตรวจสิทธิ์สมัครสมาชิก', 404, 'feature_disabled');
  if (!env.RATE_LIMIT_PEPPER) return failure('ระบบตรวจสิทธิ์ยังไม่พร้อมใช้งาน', 503, 'admission_unavailable');
  const timestamp = Math.floor(timestampMs / 1000);
  if (await admissionHoldValid(request, env, timestamp)) {
    return failure('กรุณารอก่อนตรวจสิทธิ์ใหม่ หากข้อมูลไม่ถูกต้องให้แจ้งผู้ดูแล', 429, 'screening_paused');
  }
  const body = await readJson(request, 256);
  if (Object.keys(body).length !== 1 || typeof body.dateOfBirth !== 'string') {
    return failure('กรุณาระบุวันเดือนปีเกิดให้ถูกต้อง', 400, 'invalid_date');
  }
  const decision = admissionDecision(body.dateOfBirth, timestampMs);
  if (decision === 'invalid_date') return failure('กรุณาระบุวันเดือนปีเกิดให้ถูกต้อง', 400, decision);
  if (decision === 'under_minimum_age' || decision === 'guardian_review_required') {
    const message = decision === 'under_minimum_age'
      ? 'ChatGun ยังไม่สามารถให้บริการสมัครสมาชิกกับคุณได้'
      : 'ต้องผ่านขั้นตอนอนุญาตและตรวจสอบที่เหมาะสมก่อนสมัคร ขณะนี้ระบบยังไม่พร้อมรับสมัคร';
    return appendCookies(json({ decision, message, registrationAvailable: false }), [await holdCookie(request, env, timestamp)]);
  }
  return json({ decision, message: 'ระบบสมัครสมาชิกใหม่ยังไม่เปิดให้บริการ', registrationAvailable: false });
}
