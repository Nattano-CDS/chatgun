# 13+ admission screening rehearsal — 25 December 2026

The owner selected a minimum product age of 13. This change is the first,
isolated technical admission gate; it does not authorize a public or youth
launch. Existing sign-in, adult owner-pilot invitations and age-safety holds
remain unchanged. No Production flags, records, bindings, roles, providers or
deployments were changed for this work.

## Implemented
- The optional Thai age screen appears only when
  `DEPLOYMENT_ENVIRONMENT` is explicitly development, test, preview or uat and
  `PUBLIC_AGE_SCREENING_ENABLED=true`; otherwise the form and endpoint stay closed.
- Classifies DOB transiently on the server using the Bangkok calendar.
  Under 13 cannot register, 13–19 requires the pending reviewed authorization
  process, and adults receive an honest registration-not-open result.
  No account, OAuth flow, provider request, raw DOB or parent contact is created
  by the screening endpoint.
- A signed, origin-bound, HTTP-only, secure generic hold marker lasts 15 minutes
  for denied screens. It contains no DOB, age band or account identifier.
  This is only a retry deterrent, not independent age assurance.
- Production public OAuth account creation and email OTP registration fail
  closed even if the broad registration flag is accidentally enabled.
  Existing identities can authenticate, and the restricted invitation path
  remains governed by its separate controls.
- No new D1 migration, secret, third-party service or paid dependency.

## Evidence
35 targeted age, admission, auth and provider tests passed in isolated Node
SQLite fixtures, plus 12 existing acceptance and controlled-beta tests (47
total). This is not live provider, physical device or guardian verification.
Production inspection read 21 applied D1 migrations with zero foreign-key
violations, and confirmed the current deployed SHA is c9327e7913ea09577c06b8a0f70f953f21d0aecb.
The new branch is based on main 741b23fe6294dcd983eb313ff4c0444ebe629ffd.

## Required before enabling any real 13+ enrollment
- Qualified review of the Thai legal basis, age bands, terms, parental authority,
  notices and withdrawal under the applicable law, including PDPA section 20.
  Reference: https://mdes.go.th/law/detail/3577-Personal-Data-Protection-Act-B-E2562-2019-
- Implement proportionate, verified guardian authorization and age assurance
  (not self-declaration or a child-supplied contact alone), with a minimal,
  revocable evidence record and a correction/review route.
- Youth accounts require separate server-enforced privacy defaults: no public
  location/nearby discovery, unsolicited adult-minor contact, public activity,
  targeted ads, or unreviewed media. A blanket parental inbox reader is not proposed.
- Staff and rehearse reporting, blocking, moderation, independent review,
  emergency escalation, deletion and retention; test cross-age isolation and
  real devices/accounts in a protected UAT environment.
- Keep public registration, public youth admission, new media and advertising
  off until the applicable controls and approvals are verified.

No configuration in this PR turns real enrollment on. Enabling the isolated
rehearsal must be a separate, scoped UAT-only action.
