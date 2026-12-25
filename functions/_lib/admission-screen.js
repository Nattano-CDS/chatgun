// 21+ self-declaration for public OAuth admission. Not independent age proof.
import { constantTimeEqual, hmac } from './crypto.js';
import { cookie, parseCookies } from './http.js';
import { requiredAcceptanceVersions } from './acceptance.js';

export const AGE_DECLARATION_COOKIE = '__Host-cg_age_declaration';
const TTL = 600;
const enabled = value => String(value || '').trim().toLowerCase() === 'true';
const environment = env => String(env.DEPLOYMENT_ENVIRONMENT || '').trim().toLowerCase();

export function adultDeclarationRequired(env) {
  return environment(env) === 'production' || enabled(env.PUBLIC_21_PLUS_DECLARATION_ENABLED) || enabled(env.PUBLIC_18_PLUS_DECLARATION_ENABLED);
}

function noticeVersion(env) {
  try { return requiredAcceptanceVersions(env)?.adultNotice || null; }
  catch { return null; }
}

// The current public notice must expressly encode the 21+ rule. Old 18+
// declarations are never relabelled as 21+ or silently reused.
export function adultNoticeMinimumAge(version) {
  return /(?:^|[-_])21(?:plus|[-_]plus)(?:[-_]|$)/iu.test(String(version || '')) ? 21 : 18;
}

// This version is strictly separate from the approved account-only release.
export const PUBLIC_SOCIAL_VERSIONS = Object.freeze({
  adultNotice: 'adult-public-21plus-social-v1',
  terms: 'terms-public-social-v1',
  privacy: 'privacy-public-social-v1',
});
export const PUBLIC_GALLERY_VERSIONS = Object.freeze({
  adultNotice: PUBLIC_SOCIAL_VERSIONS.adultNotice,
  terms: 'terms-public-social-gallery-v2',
  privacy: 'privacy-public-social-gallery-v2',
});
export const PUBLIC_GALLERY_POST_REVIEW_VERSIONS = Object.freeze({
  adultNotice: PUBLIC_SOCIAL_VERSIONS.adultNotice,
  terms: 'terms-public-social-gallery-v3',
  privacy: 'privacy-public-social-gallery-v3',
});
const samePublicVersions = (env, v) => env.ADULT_NOTICE_VERSION === v.adultNotice
  && env.TERMS_VERSION === v.terms && env.PRIVACY_VERSION === v.privacy;
export function publicGalleryPolicyApproved(env) {
  return enabled(env.PUBLIC_21_PLUS_GALLERY_APPROVED) && (samePublicVersions(env, PUBLIC_GALLERY_VERSIONS) || publicGalleryPostReviewPolicyApproved(env));
}
export function publicGalleryPostReviewPolicyApproved(env) {
  return enabled(env.PUBLIC_21_PLUS_GALLERY_APPROVED) && enabled(env.PUBLIC_21_PLUS_GALLERY_POST_REVIEW_APPROVED)
    && samePublicVersions(env, PUBLIC_GALLERY_POST_REVIEW_VERSIONS);
}
export function publicSocialCoreMode(env) {
  return environment(env) === 'production'
    && (samePublicVersions(env, PUBLIC_SOCIAL_VERSIONS) || publicGalleryPolicyApproved(env))
    && ['PUBLIC_21_PLUS_SOCIAL_APPROVED','PUBLIC_21_PLUS_DECLARATION_ENABLED','ACCEPTANCE_FLOW_ENABLED',
      'SOCIAL_APP_ENABLED','ADULT_ONBOARDING_ENABLED','FRIEND_REQUESTS_ENABLED',
      'MODERATION_TOOLS_ENABLED','ACCOUNT_MODERATION_ENABLED','MANUAL_RETENTION_ENABLED'].every(key=>enabled(env[key]))
    && ['BETA_INVITATION_REGISTRATION_ENABLED','BETA_ENROLLMENT_REQUIRED','UAT_PRIVATE_COHORT_REQUIRED',
      'MEDIA_UPLOAD_ENABLED','RATINGS_ENABLED','IDENTITY_VERIFICATION_ENABLED','SENSITIVE_CONTENT_ENABLED'].every(key=>!enabled(env[key]))
    && !!env.RATE_LIMIT_PEPPER;
}

// The gallery switch does not enable legacy media in chats, private albums or
// sensitive content. Closing the gallery leaves the approved text core available.
export function publicProfileGalleryEnabled(env) {
  return publicSocialCoreMode(env) && publicGalleryPolicyApproved(env)
    && enabled(env.PUBLIC_PROFILE_GALLERY_ENABLED) && enabled(env.MEDIA_QUARANTINE_ENABLED)
    && typeof env.MEDIA?.put === 'function' && typeof env.MEDIA?.get === 'function'
    && typeof env.MEDIA?.delete === 'function';
}
export function publicGalleryPostReviewEnabled(env) {
  return publicProfileGalleryEnabled(env) && publicGalleryPostReviewPolicyApproved(env);
}
export function publicCoreEligibility(env) {
  return publicSocialCoreMode(env) && (publicGalleryPostReviewPolicyApproved(env) ? 'gallery-v3' : publicGalleryPolicyApproved(env) ? 'gallery-v2' : true);
}

// A distinct public account-only release is independent of the signup switch.
// Closing registration must not reopen legacy social/profile features.
export function publicAccountOnlyMode(env) {
  return environment(env) === 'production' && /^adult-public-21plus-/iu.test(String(env.ADULT_NOTICE_VERSION || '').trim()) && !publicSocialCoreMode(env);
}

export function publicRegistrationEnabled(env) {
  if (!enabled(env.NEW_ACCOUNT_REGISTRATION_ENABLED)) return false;
  if (enabled(env.UAT_PRIVATE_COHORT_REQUIRED)) return false;
  // Keep historical isolated test fixtures working. A Production release always
  // requires a separate, expressly qualified release and public policy versions.
  if (!adultDeclarationRequired(env)) return !enabled(env.PUBLIC_AGE_SCREENING_ENABLED);
  if (!enabled(env.PUBLIC_21_PLUS_DECLARATION_ENABLED) || adultNoticeMinimumAge(noticeVersion(env)) !== 21 || !env.RATE_LIMIT_PEPPER) return false;
  if (environment(env) !== 'production') return true;
  if (!enabled(env.PUBLIC_21_PLUS_REGISTRATION_APPROVED)) return false;
  const versions = requiredAcceptanceVersions(env);
  if (Object.values(versions).some(v => /-public-(?:21plus-)?social-/iu.test(v)) && !publicSocialCoreMode(env)) return false;
  // All three documents must be explicitly public policy versions. Merely
  // changing the age-notice label cannot authorize old owner-pilot terms.
  // Invitation-based admission must be switched off for the public phase;
  // otherwise a legacy invite could avoid the public age-declaration step.
  if (enabled(env.BETA_INVITATION_REGISTRATION_ENABLED) || enabled(env.BETA_ENROLLMENT_REQUIRED)) return false;
  return /^adult-public-21plus-[a-z0-9][a-z0-9.-]*$/iu.test(versions.adultNotice)
    && /^terms-public-[a-z0-9][a-z0-9.-]*$/iu.test(versions.terms)
    && /^privacy-public-[a-z0-9][a-z0-9.-]*$/iu.test(versions.privacy)
    && !Object.values(versions).some(v => /(?:owner[-_ ]?pilot|private[-_ ]?uat|single[-_ ]?operator|preview|uat)/iu.test(v));
}

const msg = (request, state, version, issuedAt) =>
  `chatgun-adult-21plus-declaration-v2:${new URL(request.url).origin}:${state}:${version}:${issuedAt}`;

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
