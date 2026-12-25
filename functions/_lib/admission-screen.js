// 18+ self-declaration for public OAuth admission. Not independent age proof.
import { constantTimeEqual, hmac } from './crypto.js';
import { cookie, parseCookies } from './http.js';
import { requiredAcceptanceVersions } from './acceptance.js';

export const AGE_DECLARATION_COOKIE = '__Host-cg_age_declaration';
const TTL = 600;
const enabled = value => String(value || '').trim().toLowerCase() === 'true';
const environment = env => String(env.DEPLOYMENT_ENVIRONMENT || '').trim().toLowerCase();

export function adultDeclarationRequired(env) {
  return environment(env) === 'production' || enabled(env.PUBLIC_18_PLUS_DECLARATION_ENABLED);
}

function noticeVersion(env) {
  try { return requiredAcceptanceVersions(env)?.adultNotice || null; }
  catch { return null; }
}

export function publicRegistrationEnabled(env) {
  if (!enabled(env.NEW_ACCOUNT_REGISTRATION_ENABLED)) return false;
  if (enabled(env.UAT_PRIVATE_COHORT_REQUIRED)) return false;
  // Keep historical isolated test fixtures working. A Production release always
  // requires a separate, expressly qualified release and public policy versions.
  if (!adultDeclarationRequired(env)) return !enabled(env.PUBLIC_AGE_SCREENING_ENABLED);
  if (!enabled(env.PUBLIC_18_PLUS_DECLARATION_ENABLED) || !noticeVersion(env) || !env.RATE_LIMIT_PEPPER) return false;
  if (environment(env) !== 'production') return true;
  if (!enabled(env.PUBLIC_18_PLUS_REGISTRATION_APPROVED)) return false;
  const versions = requiredAcceptanceVersions(env);
  return !Object.values(versions).some(v => /(?:owner[-_ ]?pilot|private[-_ ]?uat|single[-_ ]?operator|preview|uat)/iu.test(v));
}

const msg = (request, state, version, issuedAt) =>
  `chatgun-adult-declaration-v1:${new URL(request.url).origin}:${state}:${version}:${issuedAt}`;

export function clearAgeDeclaration() {
  return cookie(AGE_DECLARATION_COOKIE, '', 0);
}

export async function ageDeclarationCookie(request, env, state, confirmedAdult, issuedAt) {
  const version = noticeVersion(env);
  if (confirmedAdult !== true || !adultDeclarationRequired(env) || !publicRegistrationEnabled(env) || !version) return clearAgeDeclaration();
  const mac = await hmac(env.RATE_LIMIT_PEPPER, msg(request, state, version, issuedAt));
  // OAuth returns via a top-level cross-site GET, so use SameSite=Lax.
  return cookie(AGE_DECLARATION_COOKIE, `${issuedAt}.${mac}`, TTL);
}

export async function verifiedAgeDeclaration(request, env, state, timestamp) {
  const version = noticeVersion(env);
  if (!version || !env.RATE_LIMIT_PEPPER || !adultDeclarationRequired(env) || !publicRegistrationEnabled(env)) return null;
  const match = /^(\d{1,12})\.([A-Za-z0-9_-]{43})$/u.exec(parseCookies(request)[AGE_DECLARATION_COOKIE] || '');
  if (!match) return null;
  const declaredAt = Number(match[1]);
  if (!Number.isSafeInteger(declaredAt) || declaredAt > timestamp || declaredAt + TTL <= timestamp) return null;
  const expected = await hmac(env.RATE_LIMIT_PEPPER, msg(request, state, version, declaredAt));
  return constantTimeEqual(match[2], expected) ? { noticeVersion: version, declaredAt } : null;
}

export async function priorAdultDeclaration(db, userId, version) {
  if (!version) return null;
  const event = await db.prepare(`
    SELECT declared_at FROM age_assurance_events
    WHERE user_id=? AND notice_version=? AND age_band='adult_18_plus'
      AND method='self_declaration' AND revoked_at IS NULL
    ORDER BY declared_at DESC LIMIT 1
  `).bind(userId, version).first();
  return event ? Number(event.declared_at) : null;
}
