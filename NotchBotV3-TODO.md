# NotchShare + NotchMail: what's left for you

The code, tests and UI are done (server 47/47 tests, desktop 145 pass / 0 fail / 3 skipped, both typechecks clean, `electron-vite build` OK).
Everything below is **setup or verification that only you can do**: it needs your accounts, credentials or a real deploy.

---

## 1. Deploy the AWS changes (nothing is deployed yet)

`infra/template.yaml` now adds: private S3 share bucket, `ShareTable` (+ `byDue` index), `MailTable`, a KMS key for mail tokens, IAM permissions, an hourly cleanup EventBridge rule, Lambda memory 1024 MB, CORS `PATCH`.
The template parses and has no dangling references, but it has **never been deployed**.

- [ ] Set the env vars below, then run `node infra/deploy.mjs`.
- [ ] Check the CloudFormation events for IAM/permission errors on first deploy (S3, KMS, DynamoDB GSI, EventBridge → Lambda permission).
- [ ] Confirm the hourly cleanup rule fires (CloudWatch logs for the Lambda, look for the sweep).
- [ ] Check the stack outputs for the Function URL and note it down.

| Deploy env var | Maps to template parameter | Needed for |
|---|---|---|
| `NOTCH_PUBLIC_BASE_URL` | `PublicBaseUrl` | Share links and OAuth callbacks (see §2). Empty = the raw Function URL. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | `GoogleClientId` / `GoogleClientSecret` | Gmail sending |
| `MS_CLIENT_ID` / `MS_CLIENT_SECRET` | `MicrosoftClientId` / `MicrosoftClientSecret` | Outlook / Microsoft 365 sending |

Optional template parameters (defaults are fine): `ShareMaxFileMb`, `ShareUserQuotaMb`.
KMS (`MAIL_KMS_KEY_ID`) is created and wired by the template. You do not set it yourself in production.

## 2. Pick the public URL for share links

Share links look like `<PUBLIC_BASE_URL>/s/<token>`. OAuth callbacks use the same origin.

- [ ] Decide the domain (e.g. `share.notchai.com`). The raw Lambda Function URL works but is ugly and can't be rebranded later without breaking old links.
- [ ] If using a custom domain: create the CloudFront distribution or API domain in front of the Function URL, add the DNS record and the ACM certificate.
- [ ] Set `NOTCH_PUBLIC_BASE_URL` to that origin **before** the first real link is created.

## 3. Google OAuth app (for Gmail)

- [ ] Google Cloud Console → create a project → enable the **Gmail API**.
- [ ] OAuth consent screen: app name, support email, logo, privacy-policy URL, authorised domain.
- [ ] Add scopes: `openid`, `email`, `https://www.googleapis.com/auth/gmail.send`.
- [ ] Create an OAuth client of type **Web application**. Authorised redirect URI: `<PUBLIC_BASE_URL>/oauth/callback/google`.
- [ ] While the app is in "Testing", add your own Google accounts as test users. Refresh tokens expire after 7 days in this mode.
- [ ] To let the public connect: submit the app for **Google verification**. `gmail.send` is a sensitive scope, so Google requires a privacy policy, a homepage and a demo video. This takes days to weeks.
- [ ] Put the client ID and secret into `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` and redeploy.

## 4. Microsoft app registration (for Outlook / Microsoft 365)

- [ ] Azure Portal → Entra ID → App registrations → New registration.
- [ ] Supported account types: **multi-tenant + personal Microsoft accounts**.
- [ ] Redirect URI (platform: Web): `<PUBLIC_BASE_URL>/oauth/callback/microsoft`.
- [ ] API permissions (delegated): `Mail.Send`, `offline_access`, `openid`, `email`.
- [ ] Certificates & secrets → create a client secret. Note the expiry date; secrets expire and mail connections break when they do.
- [ ] Optionally complete **publisher verification** so users don't see an "unverified" warning, and some organisations require admin consent.
- [ ] Put the client ID and secret into `MS_CLIENT_ID` / `MS_CLIENT_SECRET` and redeploy.

## 5. Things I could not test, and you should after deploy

None of these has been exercised against the real service. The test suite fakes only the Google/Microsoft HTTP endpoints.

- [ ] Real **Gmail send** with and without an attachment, and one near the 25 MB limit.
- [ ] Real **Microsoft Graph send**, including one attachment over 3 MB. That uses the upload-session path.
- [ ] **Token refresh** after the access token expires (wait an hour, send again).
- [ ] **Reconnect** flow after revoking the app in your Google/Microsoft account settings.
- [ ] A real **S3 upload and download** of a large file (hundreds of MB) for sharing, including the progress bar and cancel.
- [ ] Open a share link in a browser on **another device** (preview, download, password gate, expired and revoked pages).
- [ ] **Revoke** a link, then reload the public page. Confirm it dies immediately.
- [ ] The **cleanup sweep** actually deletes an expired file after the 24 h grace period.
- [ ] Drag-and-drop onto the **packaged Electron notch** (I verified the UI with mocked data in Electron and the logic with real HTTP tests, but not drag-and-drop in the packaged app).
- [ ] Sign-out / **account deletion** removes the user's shares and mail data.

## 6. Local development (no AWS needed)

- Server without AWS: runs with the in-memory tables and a local object store (`/_dev/obj`).
- To try mail locally you still need real Google/Microsoft credentials. Set `GOOGLE_CLIENT_ID/SECRET` or `MS_CLIENT_ID/SECRET` and `MAIL_TOKEN_KEY` (any long random string; used to encrypt refresh tokens locally).
- For a local OAuth callback, `PUBLIC_BASE_URL` must be `http://localhost:<port>` and that exact URL must be registered in both OAuth apps.

## 7. Known limitations (decisions for you, not bugs)

- [ ] **No "private link requiring sign-in".** The spec asked for it. Password protection is the substitute. Building real sign-in-gated links needs a viewer login system.
- [ ] **No antivirus scanning** of uploads. There is only an executable/extension blocklist and file-signature checks. If you want it: ClamAV or a managed scanner on S3 upload.
- [ ] **Revocation isn't instant for already-issued storage URLs.** The app URL dies immediately, but a pre-signed S3 URL stays valid for up to 60 s (download) or 15 min (preview). Shorten the TTLs in `config.ts` if that matters.
- [ ] **Mail can only say "accepted by Gmail/Outlook", never "delivered".** Providers don't report delivery to the sender.
- [ ] **Full links live only on the PC that created them.** The server stores only a hash of the token. On another device use "Get new link", which replaces the old link.
- [ ] **No spec-mandated PostgreSQL.** I used DynamoDB (matches the existing stack), so there are no SQL migrations. The "migration" is the two new tables and one index created by the deploy.

## 8. Docs not written yet

- [ ] README section for NotchShare / NotchMail (setup, env vars, how to run).
- [ ] An in-app Help topic for sharing and email.
- [ ] A privacy-policy page covering stored files, mail history (180 days: recipients, subject, attachment names, message ID only) and OAuth tokens. **Google verification requires this.**

## 9. Housekeeping

- [ ] The repo has a lot of uncommitted changes (see `git status`). Nothing has been committed. Review and commit when ready.
- [ ] `scratch/` at the repo root holds throwaway patch scripts I used. Delete it.
- [ ] `apps/desktop/scripts/ui-harness/` is a screenshot harness I added (`mock.ts`, `notch.tsx`, `studio.tsx`, `shoot.cjs`, `vite.config.mts`). Keep it for UI checks, or delete it.
- [ ] `tsconfig.*.tsbuildinfo` files show as modified. Consider git-ignoring them.
