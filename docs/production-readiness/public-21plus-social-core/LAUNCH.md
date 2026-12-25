# Draft: public 21+ core social release (not authorized to deploy)

This extends the deployed public account-only release; its exact policy receipt is separate and intentionally unapproved. Production remains unchanged. Do not reuse account-only or PiggyPrice approval/credentials, change environment variables, or publish the draft policies without review.

## Scope
- LINE and Google; public 21+ self-declaration and current acceptance, not independent age proof.
- Text profile, optional coarse location discovery, friend requests, friend-only text chat, online presence opt-in, block and report, existing admin/account appeals/manual retention.
- No gallery, images in chat, media reuse, ratings, identity evidence, sensitive content, Facebook, OTP, games or new advertising. The social release explicitly fails closed on unsafe flag drift. Separate qualifications are needed for those services.
- No schema migration, new Worker, paid subscription, alerts, or quota expansion. Existing free usage limits still apply; public load can exhaust the quota.
- Existing users must accept the new versions; reset location and online sharing on acceptance. Both participants must have current acceptance and an unrevoked self-declaration. Legacy portrait and media endpoints are closed. Use approximate search rather than exact GPS distances.
- Owner handles moderation, account appeals, incident response and cleanup manually. Daily 19:00–22:00 local coverage is the previously documented schedule, not a claim of 24-hour coverage. Public social operation and queue capacity need explicit confirmation.

## Required before activation
1. Owner/qualified reviewer reviews the exact four files under policies, including location inference residual risk, report/message retention and privacy rights, text moderation, and age-safety. Confirm actual review, effective date, owner capacity, incident and deletion procedure. Fill the separate receipt only using actual evidence.
2. Validate exact commits, end-to-end mobile devices, real provider callbacks, deletion using a separately authorized test account, new-user acceptance and two-member interaction, abuse cases, Admin roles and review queue/cleanup, and free capacity. Public registration and actual Google linkage are still pending in account-only mode.
3. Build only with CHATGUN_RELEASE_MODE=public-21plus-social-core after receipt passes. Apply exact policy versions and PUBLIC_21_PLUS_SOCIAL_APPROVED=true only to the reviewed matching deployment. Keep social high-risk flags false. Keep signup closed until provider and cohort smoke checks pass. Preserve existing database, bindings, account and access policies. Do not deploy this draft.
4. After passing closed-registration smoke, activate registration using the separate public registration gate and verify genuine new account flow. Pause signup and affected capabilities if errors, moderation capacity or free quota become unsafe.
5. Rollback to a compatible reviewed release without deleting accounts or misrepresenting acceptance history; shut off new registration and public social approval first. Do not revert accepted policy evidence.
