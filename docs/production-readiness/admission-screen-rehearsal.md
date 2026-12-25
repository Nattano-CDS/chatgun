# 21+ public admission declaration

Owner direction (25 Dec 2026): replace the 13+ DOB rehearsal and subsequent 18+
proposal with a single 21 years or older self-declaration for new PUBLIC OAuth
accounts. Existing sign-in and private invitation-only pilot remain under their
existing, separately scoped acceptance versions. The signup checkbox is only for
new public accounts. Provider sign-in remains accessible for existing accounts.
An unknown provider identity is denied account creation unless a short-lived
confirmation is bound to its exact OAuth state, origin, expiry, and 21+ public
notice version. No birth date, ID, or guardian details are collected.

The new public account and self-declaration event are recorded atomically. The
existing schema stores an adult_18_plus age assurance category; 21+ is a subset
and its specific declaration is evidenced by the required 21plus notice version,
not by relabelling old 18+ events. Terms and Privacy acceptance remains separately
required, but current unrevoked 21+ evidence avoids a second age checkbox. Prior
18+ notice versions cannot satisfy the new 21+ rule. Known age-safety holds cannot
be bypassed by any checkbox. OTP remains unavailable in gated public OAuth mode.

Production remains closed by default. The explicit PUBLIC_21_PLUS_DECLARATION_ENABLED,
NEW_ACCOUNT_REGISTRATION_ENABLED, and separately qualified
PUBLIC_21_PLUS_REGISTRATION_APPROVED controls, approved public notice versions
with an explicitly 21plus adult notice, and acceptance flow must all be present
for public admission. Current owner-pilot/UAT policy versions are not public
qualification. Do not set qualified approval merely because the checkbox or CI
works. A self-declaration is not independently verified age or proof of legal
capacity. Public deployment also requires moderation, privacy and operational
readiness. This change makes no Production data, provider, configuration or
deployment mutation.

Production schema 21 and isolated schema 22 invitation tests are separate.
UAT-only queries are built only for the private-cohort feature. No UAT migration
is required in Production for the declaration.
