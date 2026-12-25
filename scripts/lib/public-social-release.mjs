import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';

export const PUBLIC_SOCIAL_POLICY_DIR='docs/production-readiness/public-21plus-social-core';
const expectedVersions=Object.freeze({
  adultNotice:'adult-public-21plus-social-v1',
  terms:'terms-public-social-v1',
  privacy:'privacy-public-social-v1',
  beta:'beta-public-21plus-social-v1',
  deletion:'deletion-public-social-v1',
});
const pages={'beta-notice.html':'beta','terms.html':'terms','privacy.html':'privacy','data-deletion.html':'deletion'};

// Approval applies only to the exact four policy files, the text-only social core
// release and an explicitly confirmed effective date and operator readiness.
// The existing owner-pilot receipt must never be reused for public launch.
export function approvedPublicSocial(root='.',now=Date.now()) {
  const dir=resolve(root,PUBLIC_SOCIAL_POLICY_DIR);
  const approval=JSON.parse(readFileSync(resolve(dir,'policy-release-social.json'),'utf8'));
  assert.equal(approval.scope,'public-21plus-line-google-social-core-text-only');
  assert.equal(approval.ownerApproved,true,'Social policy owner approval is required');
  assert.equal(approval.qualifiedReviewConfirmedByOwner,true,'Qualified policy review confirmation is required');
  assert.equal(approval.retentionAndIncidentResponseConfirmedByOwner,true,'Retention and incident response confirmation is required');
  assert.equal(approval.timezone,'Asia/Bangkok');
  assert.ok(typeof approval.confirmationSource==='string'&&approval.confirmationSource.trim().length>0,'Record the actual approval evidence');
  assert.match(approval.effectiveDate,/^\d{4}-\d{2}-\d{2}$/);
  assert.ok(Date.parse(approval.effectiveDate+'T00:00:00+07:00')<=now,'Approved effective date is in the future');
  assert.deepEqual(approval.versions,expectedVersions);
  assert.deepEqual(Object.keys(approval.files).sort(),Object.keys(pages).sort());
  for(const [file,versionKey] of Object.entries(pages)) {
    const raw=readFileSync(resolve(dir,'policies',file));
    assert.equal(createHash('sha256').update(raw).digest('hex'),approval.files[file],'Approved public legal text changed: '+file);
    assert.ok(raw.toString('utf8').includes('data-policy-version="'+expectedVersions[versionKey]+'"'),'Public policy version mismatch: '+file);
    if(file==='beta-notice.html') assert.ok(raw.toString('utf8').includes('data-adult-notice-version="'+expectedVersions.adultNotice+'"'));
  }
  return approval;
}
