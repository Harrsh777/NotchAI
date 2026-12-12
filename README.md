# NotchAI

A Dynamic-Island-style notch for Windows that sits under your webcam: a voice-following teleprompter, an AI copilot (Luma), quick voice notes and now-playing controls. Invisible to screen shares and recordings.

## Features

- **Voice-follow teleprompter:** your script scrolls as you speak, tolerant of ad-libs and skipped lines.
- **Luma, the AI copilot:** chat, voice and screen context. Say "Hey Luma" (opt-in, offline wake word), or bring your own Claude, OpenAI, Gemini or OpenAI-compatible model.
- **A board of tiles:** swipe through weather, timer, reminders, to-dos, clipboard history, calculator, colour picker, QR codes, clock, pet, now playing, mirror and more, or build your own tile.
- **System monitor (new):** live CPU, memory and GPU usage with history graphs.
- **macOS-style dock (new):** floating dock of pinned and running apps. While it is on, the Windows taskbar auto-hides, and it is restored when you switch the dock off.
- **Wallpapers (new):** pick a bundled wallpaper (the first two are free, the rest are Pro) from the notch to set it as your desktop picture; the notch recolours itself to match.
- **Smart screen recording (new):** record your screen and get a professionally framed video without editing. A virtual camera follows your pointer and eases in 1.2×–1.6× on whatever you click, type in or scroll, then drifts back out; random pointer wandering is ignored. Optional cursor highlight with click ripples, motion blur, and 1080p / 1440p / 4K output. The untouched original is saved next to the edited video. Start it from the Record tile or with `Ctrl+Alt+R`.
- **NotchDrop:** drop a file on the notch to convert, compress, OCR, remove backgrounds, zip, summarise, translate or transcribe it.
- **Capture tools:** screenshots, grab text from the screen, and search what you captured.
- **Now playing and calendar:** media controls and your next meeting in the notch.
- **Shareable links:** send a file as a short link with an expiry and an optional password.
- **Morning hello and pet:** the notch greets you the first time you open your laptop each morning, and a pet companion lives in the notch.
- **Mailbox:** connect Gmail, Outlook, Yahoo, iCloud or any SMTP/IMAP server with an app password. Send mail with attachments, and see the emails that matter, sorted on your PC (optional AI refinement). Passwords are encrypted with the OS keystore.
- **Invisible on screen share:** the notch is excluded from recordings and screen shares.
- **Accounts and sync:** scripts, notes and settings follow your account.

### Plans

| | Free | Pro | Enterprise |
|---|---|---|---|
| Every feature | yes | yes | yes |
| Bundled wallpapers | first 2 | all 15 | all 15 |
| AI chats per day | 30 | 150 | 600 |
| NotchDrop AI requests per day | 1,500 | 7,500 | 30,000 |
| Voice sessions per day | 600 | 3,000 | 12,000 |
| Price | Free | Monthly or yearly subscription (price shown at checkout) | Contact sales |

Daily limits are the server defaults (`CHAT_PER_DAY`, `TASK_PER_DAY`, `VOICE_PER_DAY`) multiplied by `PRO_LIMIT_MULTIPLIER` (5) and `ENTERPRISE_LIMIT_MULTIPLIER` (20). Payments go through Razorpay; see [Billing](#billing-razorpay).

## Run it

```bash
npm install
cp .env.example .env.local   # fill in Bedrock + Transcribe credentials
npm run dev                  # starts the API server and the desktop app
```

The notch appears at the top-centre of your built-in screen. Hover it, or use the shortcuts:

| Shortcut | Action |
|---|---|
| `Ctrl+Alt+N` | Open / close the notch |
| `Ctrl+Alt+P` | Start / stop teleprompter |
| `Ctrl+Alt+Space` | Pause / resume teleprompter |
| `Ctrl+Alt+↑ / ↓` | Teleprompter pace |
| `Alt+A` | Ask Luma by voice (auto-sends when you stop talking) |
| `Ctrl+Alt+J` | Quick note (dictate) |
| `Ctrl+Alt+R` | Start / stop screen recording |
| `Ctrl+Alt+H` | Hide / show NotchAI |

The app can also be driven from the command line, e.g. from a Stream Deck: `NotchAI.exe --command=prompter` (`home`, `prompter`, `prompter-playpause`, `ask`, `note`, `collapse`, `studio`, `hide`, `show`).

Other scripts: `npm run typecheck`, `npm test -w apps/desktop`, `npm run build`, `npm run dist -w apps/desktop` (Windows installer).

### Releasing a new version

**One command:** `npm run release` bumps the patch version, typechecks, builds the installer, uploads it (with retries), and checks that the public download matches. Flags: `--no-bump`, `--skip-build`, `--api` (also deploy the backend), `--site` (also redeploy the S3 website). It uses the `deploy` AWS profile.

Or step by step:

1. Bump `version` in `apps/desktop/package.json` and run `npm run dist -w apps/desktop`.
2. `node infra/upload-installer.mjs` uploads the newest installer to S3 as `NotchAI-Setup-<version>.exe` and as the stable `NotchAI-Setup-latest.exe`, and invalidates that path in CloudFront.
3. The website's download button points at `<site>/downloads/NotchAI-Setup-latest.exe`, so it needs no change per release. On Vercel, set the project's Root Directory to `notchbot` and `NEXT_PUBLIC_DOWNLOAD_URL` to that URL. `node infra/deploy-site.mjs` publishes the S3/CloudFront copy of the site.
4. Optional: set `NEXT_PUBLIC_PRICE_PRO_MONTHLY` and `NEXT_PUBLIC_PRICE_PRO_YEARLY` so the landing page shows the Pro price.

## Architecture

```
apps/server   Node API that holds all AWS credentials (binds to 127.0.0.1)
  POST /v1/chat                 Bedrock ConverseStream -> SSE, with model fallback chain
  POST /v1/transcribe/session   SigV4-presigned Amazon Transcribe WebSocket URL (60 s TTL)
  GET  /health

apps/desktop  Electron app
  main/       window placement, click-through, capture exclusion, tray, shortcuts, IPC, storage, media
  preload/    the only API the UI can call (contextIsolation + sandbox)
  renderer/   notch UI (React + motion) and the Studio window (scripts, notes, settings)
```

- **Voice:** mic → AudioWorklet (16 kHz PCM) → directly to Amazon Transcribe over a presigned WebSocket. The SDK's HTTP/2 client buffers results until the stream ends in Node, so the WebSocket API is used for real-time partials. AWS keys never reach the app.
- **Voice follow:** local fuzzy alignment of the last spoken words against the script (`lib/script.ts`), tolerant of mis-hearings, ad-libs and skipped lines.
- **Bring your own AI:** Settings → AI model lets users connect their own Anthropic Claude, OpenAI, Google Gemini or any OpenAI-compatible key/server (Ollama, LM Studio, Groq, OpenRouter). Keys are encrypted with Windows DPAPI (Electron `safeStorage`), validated before saving, never exposed to the UI, and sent only to that provider directly from the PC (`main/providers.ts`, `main/secrets.ts`).
- **Chat (built-in):** main process → server → Bedrock. The client token stays in the main process. The server logs request metadata only, never content.
- **Webcam placement:** Electron's `Display.internal` picks the built-in screen; a per-display offset in Settings lines the notch up with the lens.
- **Screen-share invisibility:** `setContentProtection` → `WDA_EXCLUDEFROMCAPTURE` (Windows 10 2004+).
- **System tile:** `main/tools/sysmon.ts` samples CPU (from `os.cpus()` deltas) and memory in the main process. GPU comes from the Windows "GPU Engine" and "GPU Adapter Memory" performance counters via PowerShell (about 4 s per read, so it runs in the background and the last value is reported), or `nvidia-smi` on Linux. The tile polls only while it is on screen.
- **Dock:** `main/tools/dock.ts` plus the `dock.html` renderer. A transparent always-on-top window sits at the bottom of the primary display and lists pinned apps (setting `dockPinned`; defaults to Explorer, Edge, Chrome, Firefox, Notepad and Calculator when installed) and running apps (`Get-Process` windows, icons from `app.getFileIcon`). Turning it on sets the taskbar to auto-hide through `SHAppBarMessage` and saves the previous state to `taskbar-state.json` in the user data folder; it is restored when the dock is turned off, on quit, and on the next start after a crash. Toggle it in Studio → Settings → General.
- **Wallpapers:** the images in `apps/desktop/resources/wallpapers/` (`wallpaperN.png`) are shipped as extra resources. Clicking one copies it to the user data folder and sets it with `SystemParametersInfo`; a downscaled copy is used to pick the notch accent colour. To add one, drop a `wallpaperN.png` in that folder.
- **Smart screen recording:** capture and "virtual camera" are separate. A hidden recorder window (`renderer/src/recorder/main.ts`) captures the screen with `getDisplayMedia` (granted only to that window, for the screen under the pointer) and records the untouched stream as `… (original).mp4`. Every frame, a `Camera` (`shared/camera.ts`, pure and unit-tested in `test/camera.test.ts`) picks a viewport of that stream, which is drawn to an output canvas with eased motion, light motion blur and the cursor highlight, and recorded as the edited video. The main process (`main/tools/recorder.ts`) feeds it the pointer position (60 Hz) and, from `resources/input-helper.ps1` (Windows low-level hooks), clicks, scrolling and "a key was pressed". The helper never reads which key; typing only tells the camera to stay on the field you clicked. Nothing is uploaded; files go to Videos → NotchAI together with a small `.events.json` of the pointer trail. With every effect off, only the plain capture is saved.
- **Now playing:** `resources/media-helper.ps1` bridges Windows Global System Media Transport Controls (Spotify, browsers, etc.).
- **Liquid Glass theme:** the notch samples the screen behind it and refracts it in a WebGL shader, with edge lensing, a frosted blur, chromatic dispersion and a specular rim (`notch/LiquidGlass.tsx`). Sampling uses `getDisplayMedia`, which is allowed only for the notch window and only while the notch is excluded from capture. If capture isn't available, the notch falls back to a static frosted look.
- **"Hey Luma":** opt-in (Settings → “Hey Luma”). `resources/wake-helper.ps1` runs the *offline* Windows speech recognizer (System.Speech), with a wake grammar competing against dictation so ordinary speech doesn't trigger it. Nothing leaves the PC until the phrase is heard (`main/wake.ts`).
- **Local commands:** these work typed or spoken, with any provider, and skip the AI round trip (`lib/intents.ts`). Examples: "save this", "note that …", "set a timer for 5 minutes", "play lofi beats on Spotify", "pause / next song", "open Calculator", "open my notes". Apps are launched only from existing Start Menu shortcuts or a fixed list of Windows URIs (`main/actions.ts`). It never runs arbitrary commands.
- **Calendar:** paste a private iCal (.ics) link from Google, Outlook or iCloud in Settings → Calendar (`main/calendar.ts`, `main/ics.ts`).
  - Links are stored encrypted.
  - Events are parsed with ical.js, including recurrences, exceptions and time zones, and refresh every 10 minutes.
  - The next event shows in the notch.
- **Conversation history:** Luma conversations are saved on the PC (the last 100). Reopening Luma within 30 minutes resumes the last one. Studio → History lets you browse, search, continue or delete them. You can turn saving off in Settings → Privacy.
- **Data:** scripts, notes, conversations and settings are JSON in `%APPDATA%\NotchAI\data`, written atomically. API keys and calendar links are in `secrets.json`, encrypted with DPAPI. "Delete everything" is in Settings → Privacy.

## Accounts and the hosted backend (AWS)

Everything runs behind an account. People download the app, take a walkthrough, create an account on the website, verify their email through a link, and sign in. Sign-in is a browser hand-off, so the password is only ever typed on the website.

```
App ──opens──▶ website /login?app=1&challenge=…   (PKCE)
Website ──POST /v1/auth/login──▶ API ──▶ Cognito
Website ──redirect──▶ http://127.0.0.1:<port>/callback?code=…   (one-time, 2 min, bound to the challenge)
App ──POST /v1/auth/token {code, verifier}──▶ tokens (refresh token stored with Windows DPAPI)
```

- **Website** (`notchbot/`, static export): /signup, /login, /verify, /forgot, /reset. It is published to S3 behind CloudFront (HTTPS, HSTS, CSP, no framing).
- **Email verification:** Cognito sends a branded email whose button opens `/verify?email=…&code=…` on the website (`MailFunction` in `infra/template.yaml`).
- **Multi-tenant data:** one DynamoDB table with partition key `U#<user id>`. The user id comes only from the verified access token, never from the request. Scripts, notes, conversations and appearance settings sync per user (last write wins, tombstones for deletes). The desktop keeps a separate folder per account, and API keys and calendar links are scoped per account too.
- **Audit log:** every sign-up, verification, login (success and failure), app authorization, token issue, sign-out, password reset, chat/voice use, sync, data deletion and account deletion is written to an append-only table (`AuditTable`, 400-day retention). It stores who, what, when, IP and user agent, and never content or secrets. Users can see their own recent activity under Account → Recent security activity.
- **Abuse limits:** per-user limits for chat, voice and sync, per-IP and per-email limits on sign-up, login and email sending, reserved Lambda concurrency of 25, request-size limits and a 120 s timeout. Sign-up, resend and reset never reveal whether an address is registered.
- **No stored AWS keys:** Bedrock, Transcribe, Cognito and DynamoDB use the function's IAM role, scoped to just those resources.
- **Monitoring:** CloudWatch alarms for errors, throttles and unusual volume. Set `NOTCH_ALARM_EMAIL` when deploying to get email alerts.
- **Account deletion:** Account → Delete account removes the user's cloud data, tenant record and Cognito account after a password check. The audit trail is kept.

Deploy / update (uses your default AWS credentials; idempotent):

```bash
node infra/deploy.mjs        # Cognito, tables, Lambda, and the website hosting
node infra/deploy-site.mjs   # build the website and publish it
```

Override with `NOTCH_AWS_REGION`, `NOTCH_STACK`, `NOTCH_SITE_URL` (custom domain for email links), `NOTCH_DOWNLOAD_URL` (installer link shown on the site).

Tests against the live deployment:

```bash
node infra/e2e.mjs <apiUrl> <userPoolId>                                        # accounts, PKCE, isolation, sync, audit, deletion
E2E_API=… E2E_POOL=… E2E_CLIENT=… npx electron apps/desktop/scripts/e2e-desktop.cjs   # real app: sign-in hand-off, sync, sign-out isolation
E2E_SITE=… E2E_POOL=… npx electron apps/desktop/scripts/e2e-site.cjs                  # live website forms in a headless browser
```

The desktop app talks to the endpoints in `apps/desktop/src/shared/endpoints.ts`. For local development, run `npm run dev` with `NOTCH_API_URL` and `NOTCH_SITE_URL` set, and `NOTCH_DEV_AUTH=1` on the local server to accept `Bearer dev` as a test user.

## Billing (Razorpay)

Plans: **Free** (daily limits), **Pro** (monthly or yearly Razorpay subscription; limits × `PRO_LIMIT_MULTIPLIER`, default 5) and **Enterprise** (contact sales; limits × `ENTERPRISE_LIMIT_MULTIPLIER`, default 20). Pro prices are read live from your Razorpay plans and never hard-coded. Card/UPI details are only entered on Razorpay's hosted checkout page; the app just opens the link the server returns.

Server environment (in `.env.local` for local runs; passed to the stack by `npm run deploy` when set, otherwise the stack keeps its current values):

| Variable | |
|---|---|
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | API keys (Dashboard → Account & Settings → API Keys). Use `rzp_test_…` keys for test mode. |
| `RAZORPAY_WEBHOOK_SECRET` | Secret you set on the webhook. |
| `RAZORPAY_PRO_MONTHLY_PLAN_ID`, `RAZORPAY_PRO_YEARLY_PLAN_ID` | `plan_…` ids (either one is enough). |
| `NOTCH_SALES_CONTACT` | Enterprise contact link (`mailto:…` or `https://…`). |
| `PRO_LIMIT_MULTIPLIER`, `ENTERPRISE_LIMIT_MULTIPLIER`, `BILLING_GRACE_DAYS` | Optional (defaults 5, 20, 3). |

Razorpay setup: create the Pro plan(s) under **Subscriptions → Plans**, then add a webhook under **Account & Settings → Webhooks** pointing at `<ApiUrl>/v1/billing/webhook` with the `subscription.*` events (authenticated, activated, charged, pending, halted, cancelled, completed, paused, resumed).

Endpoints: `GET /v1/billing`, `POST /v1/billing/subscribe` `{ plan: "pro", interval: "monthly" | "yearly" }` → `{ url }`, `POST /v1/billing/cancel` (paid subscriptions run to the end of the period), and the public `POST /v1/billing/webhook` (HMAC-verified, idempotent). Enterprise is assigned by an operator: put an item `pk = U#<user sub>`, `sk = BILLING` in the data table with attribute `billing = { plan: "enterprise", status: "active", updatedAt: <epoch ms> }`. Tests: `npm test -w apps/server`.

## Code signing

`npm run dist -w apps/desktop` signs automatically when credentials are in the environment (see `apps/desktop/electron-builder.config.cjs`). Without them it builds an unsigned installer and prints a warning.

- **Azure Trusted Signing (recommended):**
  - Set `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_SIGN_ENDPOINT`, `AZURE_SIGN_ACCOUNT`, `AZURE_SIGN_PROFILE` and `AZURE_SIGN_PUBLISHER`.
  - It needs a verified organisation, or an individual developer account in the US or Canada.
  - It costs about $10/month.
- **OV/EV certificate (.pfx):** set `CSC_LINK` (a path, URL or base64) and `CSC_KEY_PASSWORD`. `CSC_PUBLISHER_NAME` is optional.

Signing removes the "unknown publisher" warning. With an OV certificate, SmartScreen can still warn until the app builds up download reputation. EV certificates and Trusted Signing avoid most of that wait.

## Not done yet (planned)

- **Email sending limits:** Cognito's built-in sender allows about 50 emails per day. For launch, verify a sending domain in Amazon SES, request production access, and switch the user pool to SES.
- **A custom domain** (for example notchbot.com) for the website and API, so links and the installer URL are branded.
- **Signed installer:** the published installer is unsigned, so Windows SmartScreen warns on install.
- A real signing certificate or Trusted Signing account. The build is ready for one.
- Auto-update (electron-updater), a per-user storage quota, and Meeting mode (live captions and summaries).
