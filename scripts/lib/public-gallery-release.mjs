import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
export const PUBLIC_GALLERY_POLICY_DIR='docs/production-readiness/public-21plus-profile-gallery';
const versions=Object.freeze({adultNotice:'adult-public-21plus-social-v1',terms:'terms-public-social-gallery-v2',privacy:'privacy-public-social-gallery-v2',beta:'beta-public-21plus-social-gallery-v2',deletion:'deletion-public-social-gallery-v2'});
const pages={'beta-notice.html':'beta','terms.html':'terms','privacy.html':'privacy','data-deletion.html':'deletion'};
export function approvedPublicGallery(root='.',now=Date.now()){
  const dir=resolve(root,PUBLIC_GALLERY_POLICY_DIR),approval=JSON.parse(readFileSync(resolve(dir,'policy-release-gallery.json'),'utf8'));
  assert.equal(approval.scope,'public-21plus-line-google-text-social-general-profile-gallery-only');
  assert.equal(approval.ownerApproved,true);
  assert.equal(approval.qualifiedReviewConfirmedByOwner,true);
  assert.equal(approval.manualMediaReviewAndRetentionConfirmedByOwner,true);
  assert.equal(approval.timezone,'Asia/Bangkok');assert.ok(approval.confirmationSource?.trim());
  assert.match(approval.effectiveDate,/^\d{4}-\d{2}-\d{2}$/);
  assert.ok(Date.parse(approval.effectiveDate+'T00:00:00+07:00')<=now,'Approval effective date is future');
  assert.deepEqual(approval.versions,versions);
  assert.deepEqual(Object.keys(approval.files).sort(),Object.keys(pages).sort());
  for(const [page,kind] of Object.entries(pages)){
    const raw=readFileSync(resolve(dir,'policies',page));
    assert.equal(createHash('sha256').update(raw).digest('hex'),approval.files[page],'Reviewed gallery policy changed: '+page);
    assert.ok(raw.toString('utf8').includes('data-policy-version="'+versions[kind]+'"'));
    if(kind==='beta')assert.ok(raw.toString('utf8').includes('data-adult-notice-version="'+versions.adultNotice+'"'));
  }
  return approval;
}
