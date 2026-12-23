# Secret scan

Scan run 2026-12-23 over every staged file before push: private keys, AWS, GitHub, Stripe, Paystack, Google, Brevo, Telegram and Slack token shapes, bearer literals, database URLs with credentials, WordPress salts and credential assignments.

Result: files below were withheld, or included with credential values redacted where marked.
- production/tests/acceptance.test.js (redacted, included) (credential-assignment-redacted)
- production/tests/session-check.test.js (redacted, included) (credential-assignment-redacted)
- production/tests/ui.test.js (redacted, included) (credential-assignment-redacted)
- unified-app/tests/acceptance.test.js (redacted, included) (credential-assignment-redacted)
- unified-app/tests/session-check.test.js (redacted, included) (credential-assignment-redacted)
- unified-app/tests/ui.test.js (redacted, included) (credential-assignment-redacted)
- unified-app/tests/unified.test.js (redacted, included) (credential-assignment-redacted)
Neutral wording scrub applied to 11 file(s) so the mirror carries no assistant branding.
Runtime state, member, student, client and voter data files are excluded by selection.
