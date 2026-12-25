# 18+ admission declaration

Product decision (25 Dec 2026): replace the proposed 13+ birth-date rehearsal with a
single 18 years or older self-declaration for new-public-account OAuth admission.
The provider sign-in can still be used without the declaration to access an existing
account; an unknown provider identity is denied account creation unless a short-lived
confirmation is bound to its exact OAuth state, origin, and notice version. No birth
date, ID, or guardian details are collected. Successful new public account creation
atomically records the existing age assurance event (self_declaration only). The
post-OAuth acceptance page still requires Terms and Privacy and does not repeat the
age checkbox when a current, unrevoked declaration exists. Existing invitation and
rights/recovery pathways remain unchanged. OTP is unavailable in the gated mode.

Production remains closed by default. The explicit PUBLIC_18_PLUS_DECLARATION_ENABLED,
NEW_ACCOUNT_REGISTRATION_ENABLED, and separately qualified
PUBLIC_18_PLUS_REGISTRATION_APPROVED controls, approved public notice versions and
acceptance flow must all be present for Production public admission. Do not set
qualified approval merely because the checkbox or CI works. Current owner-pilot/UAT
policy versions are not public qualification. This is voluntary self-declaration,
not independent proof of age or legal capacity. Thai users aged 18–19 can still be
minors for particular legal purposes, including PDPA consent depending on the act.
Require qualified review, safety controls and staffed moderation before public release.
Known age safety holds cannot be removed by any checkbox. No Production configuration,
database migration, provider credentials, or deployment is changed by this commit.

Production schema 21 and isolated schema 22 invitation tests are separate. UAT-only
queries are built only when the private-cohort feature is enabled; no UAT migration
is required in Production for the declaration.
