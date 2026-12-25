# ChatGun — Public 21+ Social Login release review (25 December 2026)
**OWNER POLICY REVIEW CONFIRMED; MANUAL ADMIN OPERATIONAL PREVIEW VERIFIED; PROVIDER TESTS AND PUBLIC ACTIVATION PENDING.** This packet is not a deployment configuration. On 25 December 2026 the owner explicitly confirmed review by a knowledgeable legal/data-privacy reviewer and approved the four exact candidate pages; the owner identified themself as primary operator. The owner named themself as the operator, declined external notifications and prefers Manual Admin Panel operations to avoid new cost. Manual Admin deployed, the original owner grants renewed with audit events until 25 March 2027, and authenticated preview succeeded (31 expired items, 0 queued media, no actual deletion). Daily review is the owner’s responsibility under the approved policy; actual provider smoke tests remain pending. The existing LINE-only owner-pilot publication and its approval remain unchanged.

## Owner-requested scope
- Public self-service registration for people aged 21 or older, and login via LINE and Google in this release. Facebook remains deferred pending Meta business verification and provider-specific testing; it must not be displayed as available in this wave.
- One explicit age checkbox for a new public enrolment; no date of birth. Self-declaration is not independent age verification. Existing safety holds must remain enforced.
- OAuth, current Terms/Privacy acknowledgement, account setup and private own-account access only. Opening discovery, chat, friend requests, uploads, presence, ratings or sensitive content is out of scope. Email OTP and SMS remain off. No fake profiles and no advertising activation in this wave.
- New public registration must not coexist with legacy invitation admission. Existing users and their data are retained; they may need to accept the new approved notice/terms/privacy. Review the impact on unused invitations before activation.
- Keep Production D1 migration 21, the existing D1/R2 bindings, administration protection and automatic Production deployments paused. Do not modify UAT.

## Exact documents and release guard
- The four deliverable candidate pages are under [policies/](./policies/): [21+ notice](./policies/beta-notice.html), [terms](./policies/terms.html), [privacy](./policies/privacy.html), [deletion](./policies/data-deletion.html). The descriptions below are review notes, superseded by those exact HTML files where details differ.
- The candidate file hashes and partial approval status are recorded separately in [policy-release-public.json](./policy-release-public.json). The new `public-21plus-account` build mode checks exact hashes, public-only scope, actual owner and qualified review confirmation, retention/incident response and effective date. It does not copy or relabel the approved owner-pilot receipt.
- [Launch and verification plan](./LAUNCH.md) describes the staged Production-only activation. Do not enable registration before the closed-gate provider smoke tests and all required review/evidence.

## Proposed public notice (Thai)
**คำชี้แจง ChatGun สำหรับผู้ใช้อายุ 21 ปีขึ้นไป — ร่างเพื่อทบทวน**
ChatGun เปิดให้ผู้มีอายุ 21 ปีบริบูรณ์ขึ้นไปสมัครและเข้าสู่บัญชีผ่าน LINE หรือ Google เมื่อเปิดระยะนี้ ผู้สมัครต้องกดยืนยันอายุด้วยตนเองก่อนสร้างบัญชีและยอมรับข้อกำหนดการใช้บริการและรับทราบนโยบายความเป็นส่วนตัวฉบับปัจจุบัน การยืนยันด้วยตนเองไม่ใช่การตรวจอายุโดยอิสระ ระบบบันทึกคำประกาศ รุ่นเอกสาร และเวลา ไม่เก็บวันเกิดในขั้นตอนสมัคร ห้ามผู้ที่มีอายุต่ำกว่า 21 ปีสมัครหรือใช้งาน หากระบบตรวจพบข้อสงสัยเกี่ยวกับอายุ อาจจำกัดบัญชีและขอทบทวนสิทธิ์ตามขั้นตอนที่กำหนด โดยไม่ปลดสถานะจำกัดบัญชีโดยอัตโนมัติด้วยการกดยืนยันซ้ำ
ระยะเปิดบัญชีนี้ให้บริการสมัคร เข้าสู่ระบบ ยอมรับเอกสาร และจัดการโปรไฟล์ของตนเองเท่านั้น การค้นหาสมาชิก การส่งข้อความ การเปิดเผยตำแหน่ง สถานะออนไลน์ อัปโหลดรูป คะแนน และเนื้อหา Sensitive ยังไม่เปิดให้ใช้โดยทั่วไป การเข้าสู่ระบบผ่านรหัส OTP ทางอีเมลหรือ SMS ยังไม่เปิดใช้งาน

## Proposed Terms changes (Thai)
- ผู้ใช้ต้องมีอายุ 21 ปีบริบูรณ์ขึ้นไป ให้ข้อมูลบัญชีตามจริง และรับผิดชอบต่อการรักษาความปลอดภัยบัญชีผู้ให้บริการของตน
- สมัครด้วย LINE หรือ Google ไม่จำเป็นต้องมีคำเชิญในระยะเปิดบัญชีทั่วไป การเชื่อมบัญชีเพิ่มเติมต้องยืนยันสิทธิ์ในบัญชีเดิมและผ่านมาตรการความปลอดภัยของระบบ ไม่รับประกันว่าบัญชีจากคนละผู้ให้บริการจะเชื่อมกันโดยอัตโนมัติ
- ห้ามแอบอ้าง คุกคาม หลอกลวง เผยแพร่ข้อมูลของบุคคลอื่นโดยไม่ได้รับอนุญาต ใช้ระบบอัตโนมัติเพื่อรบกวนบริการ หรือหลีกเลี่ยงมาตรการความปลอดภัย
- ผู้ใช้สามารถขอทบทวนข้อจำกัดบัญชีหรือขอความช่วยเหลือผ่านช่องทางติดต่อผู้ดำเนินการที่แสดงบนเว็บไซต์ ผู้ดูแลหลักมีเวลาตรวจ 19.00–22.00 น. ตามเวลาไทย ไม่มีการรับรองบริการเฝ้าระวังหรือตอบกลับฉุกเฉินตลอด 24 ชั่วโมง
- ฟีเจอร์สังคมอื่น ๆ ที่ยังปิดจะต้องได้รับอนุมัติและแจ้งขอบเขตเพิ่มเติมก่อนเปิด ไม่ควรใส่ข้อมูลที่ไม่จำเป็นหรือข้อมูลของบุคคลอื่นในโปรไฟล์

## Proposed Privacy changes (Thai)
- ผู้ดำเนินการและช่องทางติดต่อให้ใช้ข้อมูลเดิมที่ยืนยันไว้ในนโยบายปัจจุบัน และตรวจสอบความถูกต้องก่อนเผยแพร่
- ChatGun รับรหัสบัญชีจากผู้ให้บริการ ชื่อ รูปโปรไฟล์ และอีเมลเท่าที่สิทธิ์ที่อนุมัติอนุญาต Google ขอ openid, email และ profile; LINE ขอ openid และ profile โดยไม่ขออีเมล ไม่ใช้ข้อมูลอีเมลที่ไม่ได้รับการยืนยันในการเชื่อมบัญชีอัตโนมัติ
- ข้อมูลการยืนยันอายุ รุ่นเอกสาร เวลายอมรับ บัญชีและโปรไฟล์ ข้อมูลเซสชัน/CSRF ในรูปแบบแฮช กระบวนการ OAuth ตัวระบุเครือข่ายในรูปแบบแฮช และข้อมูลจำกัดคำขอ ใช้เพื่อให้บริการบัญชี ป้องกันการเข้าถึงที่ไม่ได้รับอนุญาต และรองรับการจัดการบัญชี ระบบ Turnstile ของ Cloudflare ใช้เพื่อตรวจสอบความปลอดภัย
- การจัดการข้อมูลโดย Google, LINE และ Cloudflare เป็นไปตามการกำหนดค่าที่ตรวจสอบแล้ว และอาจมีการประมวลผลข้ามประเทศ ไม่อ้างว่าข้อมูลทั้งหมดอยู่ในประเทศไทย
- การสมัครระยะนี้ไม่เก็บวันเกิด แบบฟอร์มและ API ระยะบัญชีส่วนตัวรับเฉพาะชื่อที่แสดง ไม่เก็บข้อมูลเพศ/รสนิยม ประวัติหรือความสนใจจากการสมัครใหม่ และไม่แก้ไขข้อมูลเดิมโดยพลการ ข้อมูลสมาชิกอื่นและฟีเจอร์สังคมถูกปิดฝั่งเซิร์ฟเวอร์
- ไม่เปิดโหมดที่ทำให้ผู้ใช้คนอื่นค้นพบโปรไฟล์ แชท อัปโหลดรูป แสดงตำแหน่งหรือสถานะออนไลน์ในระยะนี้ การดำเนินงานเกี่ยวกับการเก็บรักษาข้อมูล การลบ สำรองข้อมูล สิทธิของเจ้าของข้อมูล และช่องทางร้องเรียนต้องตรวจสอบและเติมรายละเอียดจริงก่อนประกาศใช้ [รอทบทวน]
- Email/SMS OTP, advertising tracking, sensitive content and additional public social features are outside this activation scope.

## Proposed deletion notice (Thai)
ผู้ใช้ขอลบบัญชีผ่านหน้าบัญชีโดยยืนยันตัวตนล่าสุด หรือแจ้งผ่านช่องทางผู้ดำเนินการโดยไม่ส่งรหัสผ่าน/OTP/token การลบบัญชี ChatGun แยกจากการเพิกถอนสิทธิ์กับ LINE หรือ Google ระบบปิดการเข้าถึงและเพิกถอนเซสชันจากคำขอที่ยืนยันสำเร็จก่อน การลบไฟล์จริงและข้อมูลสำรองอาจเสร็จต่างเวลากัน ไม่รับรองกรอบเวลาที่ไม่ได้ตรวจสอบ การกู้คืนสำเนาต้องคำนึงถึงคำขอลบเดิม [ผู้ดำเนินการต้องยืนยันรอบ cleanup, ระยะเวลาเก็บข้อมูลและการรับคำขอ, ข้อยกเว้น, วิธีติดตามคิวและสำรองก่อนเผยแพร่]

## Technical/operational preflight
- Proposed version IDs: adult-public-21plus-v1, terms-public-v1, privacy-public-v1, beta-public-21plus-v1. The owner confirmed qualified review of the exact four candidate HTML files on 25 December 2026. Verify their hashes before building; do not claim the remaining operational approvals. Existing policy-release.json is restricted to line-owner-pilot and MUST NOT be relabelled as public approval.
- Google Cloud project ChatGun: distinct Production client, correctly registered https://chatgun.social/api/auth/oauth/google/callback. On 25 December 2026, the Google console showed **External / In production** after publishing the OAuth project. This is project-wide (includes separate Preview/UAT client IDs); no website UAT/Preview configuration was changed. OAuth console publication alone does not enable ChatGun signups or prove real-provider end-to-end behavior. Verify actual consent flow.
- Facebook Production app is linked to the business portfolio also used by PiggyPrice. Meta publication remains blocked by outstanding business verification; no business registration documents were available. Keep Facebook disabled and do not change PiggyPrice or reuse its app ID. Treat any future Facebook launch as a separate review.
- LINE existing login stays enabled. Verify actual LINE and Google callbacks and identity linking with consenting owner/test users, not production users' credentials. Never fabricate successful real-provider tests.
- Synthetic D1 schema-21 focused auth/regression tests passed locally (39 tests), including all three provider callback mocks with refusal without 21+ declaration, acceptance pending after valid declaration, no Facebook/LINE email collection, prior-policy rejection and invitation exclusion. This is not real provider E2E. The previous candidate SHA 8c75fd6998b503390120c61a0c9c5cd50043e9ed also passed all nine reported GitHub CI checks; re-run required workflows on any new candidate SHA.
- Before public activation: verify owner/qualified review of exact new policy documents, effective date, lawful handling of profile options, account deletion/retention & incident response capacity; release an independently tested public-policy artifact; validate the public flag sequence and rollback.
- Keep production social features closed and run security, desktop/mobile, enabled provider and registration smoke tests. The new account-only UI and server guards passed focused local integration/security tests (60 total including the draft policy guard); the actual remote browser and provider flows remain separate checks. The full browser regression now includes 390px and 1280px account-only UI cases. If any provider is not ready, do not falsely advertise it.
- Production now includes verified owner-only Manual Admin (commit 45ac654); LINE-only invitation admission and closed public signup remain. Google project publication is complete; actual website Google sign-in has not yet been enabled. No member records deleted, no new bindings, Cron or paid service.

## Read-only proposed activation flags (NOT TO APPLY)
See activation-proposal.json. Actual application requires approval and verification of current live configuration. Revert provider allowlist and close public registration first if a fault occurs; preserve real member records and accepted evidence. Do not roll back to a policy/version combination that misrepresents the scope accepted by real members.
