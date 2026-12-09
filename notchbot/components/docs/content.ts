/** The NotchAI documentation. Plain data so the page stays a server component. */

export type Block =
  | { t: "p"; text: string }
  | { t: "ul"; items: string[] }
  | { t: "ol"; items: string[] }
  | { t: "note"; text: string }
  | { t: "table"; head: string[]; rows: string[][] }
  | { t: "h3"; text: string };

export interface DocSection {
  id: string;
  title: string;
  blocks: Block[];
}

export const DOC_GROUPS: { group: string; sections: DocSection[] }[] = [
  {
    group: "Start here",
    sections: [
      {
        id: "overview",
        title: "What is NotchAI?",
        blocks: [
          { t: "p", text: "NotchAI turns the space around your laptop's webcam into a small, always-there control surface for Windows: an AI copilot, a teleprompter, a file toolbox, a screen recorder, a mailbox and a board of live tiles. At rest it is a slim black pill under your camera. Hover it and it opens into a home screen; click a tile and it grows into that tool; move away and it folds back." },
          { t: "p", text: "Everything runs behind a NotchAI account. Your scripts, notes and settings follow you to any PC you sign in on. Things that can stay on your PC (file conversion, screen recording, the email triage) do." },
        ],
      },
      {
        id: "install",
        title: "Install and sign in",
        blocks: [
          { t: "h3", text: "Requirements" },
          { t: "ul", items: ["Windows 10 (22H2) or Windows 11, 64-bit.", "A laptop with a built-in webcam (the notch sits over it) and a microphone for voice features.", "An internet connection for sign-in, Luma and syncing."] },
          { t: "h3", text: "Install" },
          { t: "ol", items: ["Download the installer from the Download section of the website. It always points to the newest version.", "Run it and choose an install location. NotchAI installs for your user account and does not need administrator rights.", "Windows SmartScreen may say “Windows protected your PC” because the installer is not code-signed yet. Click More info, then Run anyway."] },
          { t: "h3", text: "Create your account" },
          { t: "ol", items: ["On first launch a short walkthrough explains the basics.", "Choose Sign in. Your browser opens the NotchAI website, where you create an account with your email and a password.", "Open the verification email and click its button.", "Return to the app. Sign-in is a browser hand-off, so your password is only ever typed on the website, never inside the app."] },
          { t: "note", text: "Signed out, the notch only shows a sign-in card. Every feature needs an account." },
        ],
      },
      {
        id: "basics",
        title: "Using the notch",
        blocks: [
          { t: "ul", items: ["Hover the notch (or press Ctrl Alt N) to open the home screen. Move away and it folds back after a moment.", "Click a tile to open it. Opening a tool keeps the notch open while you work. Press Esc to close.", "The pin button on the home screen keeps it open even when your pointer leaves.", "Scroll or swipe sideways, or use the dots at the bottom, to move between pages of tiles.", "The ask bar at the top of the home screen sends a question to Luma. Press Enter, or click the microphone to ask by voice.", "Ctrl K opens search. The gear opens Settings. A small note at the bottom says whether the notch is hidden from screen sharing."] },
          { t: "p", text: "The notch is click-through while idle, so it never blocks the window behind it. Open Studio from the tray icon for the full-size pages: Scripts, Notes, History, Shared links, Email, Mailbox, Account, Billing, Settings and Help." },
        ],
      },
      {
        id: "shortcuts",
        title: "Keyboard shortcuts",
        blocks: [
          { t: "table", head: ["Shortcut", "What it does"], rows: [
            ["Ctrl Alt N", "Open or close the notch"],
            ["Ctrl Alt A", "Ask Luma by voice"],
            ["Ctrl Alt J", "Quick note (dictate)"],
            ["Ctrl Alt F", "Search files, folders and tools"],
            ["Ctrl Alt P", "Start or stop the teleprompter"],
            ["Ctrl Alt Space", "Pause or resume the teleprompter"],
            ["Ctrl Alt Up / Down", "Teleprompter faster / slower"],
            ["Ctrl Alt S", "Screenshot a region"],
            ["Ctrl Alt T", "Grab text from the screen"],
            ["Ctrl Alt R", "Start or stop screen recording"],
            ["Ctrl Alt H", "Hide or show NotchAI"],
            ["Ctrl K", "Search (while the home screen is open)"],
          ] },
          { t: "p", text: "A shortcut can fail to register if another program already uses it. Settings → Shortcuts shows which ones are active." },
        ],
      },
    ],
  },
  {
    group: "Assistant and voice",
    sections: [
      {
        id: "luma",
        title: "Luma, the AI copilot",
        blocks: [
          { t: "p", text: "Luma answers questions in a panel under your camera. Type, speak, or let it look at your screen for context. Conversations are saved to your account so you can pick them up later; turn that off under Settings → Privacy → Save Luma conversations and the saved ones are deleted." },
          { t: "ul", items: ["Ask from the home screen's ask bar, with Ctrl Alt A, or by saying “Hey Luma”.", "Simple commands run instantly without opening a panel, for example “Hey Luma, set a timer for 10 minutes”.", "Your own model: add an Anthropic, OpenAI, Google Gemini or compatible key in Settings → AI & Voice. Your messages then go straight from your PC to that provider, and the key is stored encrypted on your PC (Windows data protection). It is never sent to NotchAI."] },
          { t: "h3", text: "“Hey Luma” wake word" },
          { t: "p", text: "Turn it on in Settings → AI & Voice. Listening uses Windows' built-in offline speech recognition on your PC. Nothing is sent anywhere until the wake phrase is heard; after that the request is transcribed live. It is ignored while the teleprompter is running, so a script that contains the phrase cannot trigger it." },
          { t: "h3", text: "Voice and language" },
          { t: "p", text: "While the microphone glow is on, audio is streamed for live transcription and is not recorded or stored. Pick your language in Settings." },
        ],
      },
      {
        id: "teleprompter",
        title: "Voice-follow teleprompter",
        blocks: [
          { t: "p", text: "Write or paste a script in Studio → Scripts. Start it with Ctrl Alt P and the text appears right under your camera, so you look at the lens while reading. In voice-follow mode the script scrolls as you speak. It tolerates ad-libs and skipped lines." },
          { t: "ul", items: ["Ctrl Alt Space pauses and resumes; Ctrl Alt Up and Down change the speed.", "Font size, speed (words per minute), alignment, mirroring, a start countdown and width (compact or wide) are in Settings → Teleprompter.", "The notch can be excluded from screen shares, so your audience never sees the script (see Privacy)."] },
        ],
      },
      {
        id: "notes",
        title: "Quick notes and voice memos",
        blocks: [
          { t: "p", text: "Press Ctrl Alt J, dictate, and the note is saved to Studio → Notes. The Voice memos tile records audio from the microphone. Notes sync with your account." },
        ],
      },
    ],
  },
  {
    group: "Files and capture",
    sections: [
      {
        id: "notchdrop",
        title: "NotchDrop: drop a file on the notch",
        blocks: [
          { t: "p", text: "Drag any file onto the notch and choose what to do with it. Most tools run on your PC; the ones that use AI say so." },
          { t: "h3", text: "Images" },
          { t: "ul", items: ["Enhance and upscale (2× or 4×) with adjustable strength and noise reduction.", "Compress, resize and convert between formats such as JPG, PNG and WEBP.", "Remove the background, extract text (OCR, including English and Hindi), or turn images into a PDF."] },
          { t: "h3", text: "PDFs and documents" },
          { t: "ul", items: ["Summarise or translate a PDF, and ask AI questions about it.", "Convert to Word, text, page images or an Excel sheet of its tables.", "Extract embedded images, extract text, and compress.", "Zip files, and transcribe audio or video."] },
          { t: "p", text: "Daily limits for the AI-powered actions depend on your plan (see Plans). If a file can't be processed, the notch shows why instead of failing silently." },
        ],
      },
      {
        id: "capture",
        title: "Screenshots, grab text and search",
        blocks: [
          { t: "ul", items: ["Ctrl Alt S: drag a region to screenshot it.", "Ctrl Alt T: drag over any text on screen and it is copied as text (OCR), even from images and videos.", "Search files (Ctrl Alt F) finds files, folders and tools by name, and also searches what you captured."] },
        ],
      },
      {
        id: "space",
        title: "Notch Space and clipboard history",
        blocks: [
          { t: "p", text: "Notch Space is a shelf: park files while you work and drag them out where you need them. Clipboard history keeps what you copied recently so you can paste it again." },
        ],
      },
      {
        id: "recording",
        title: "Smart screen recording",
        blocks: [
          { t: "p", text: "Record your screen and get a polished demo without editing. Press Ctrl Alt R, or use the Record tile." },
          { t: "h3", text: "What it does" },
          { t: "ul", items: ["A virtual camera follows your pointer and eases in (about 1.2× to 1.6×) on what you click, type or scroll, then glides back out. It uses critically damped motion, so it never jerks.", "It ignores random movement. It zooms for intent: clicks, typing and scrolling.", "Typing is detected from the system's input activity. NotchAI never reads which keys you press.", "Your untouched, full-screen original is always saved next to the polished version, so you can re-edit later."] },
          { t: "h3", text: "Controls" },
          { t: "table", head: ["Setting", "Options"], rows: [["Smart zoom", "On / Off"], ["Cursor tracking", "On / Off"], ["Zoom intensity", "Low / Medium / High"], ["Cursor highlight", "On / Off"], ["Quality", "1080p / 1440p / 4K (4K needs a 4K screen)"]] },
          { t: "p", text: "Recordings are saved in your Videos folder, under NotchAI. The notch itself is excluded from the recording when Hide from screen capture is on." },
        ],
      },
    ],
  },
  {
    group: "Email",
    sections: [
      {
        id: "mailbox",
        title: "Mailbox: send mail and see what matters",
        blocks: [
          { t: "p", text: "Open Studio → Mailbox to connect your own email. You can send mail with attachments to anyone, and read your inbox to see the emails that need you. It works with Gmail, Outlook / Hotmail, Yahoo, iCloud and any provider that offers SMTP and IMAP." },
          { t: "h3", text: "Connect an account" },
          { t: "ol", items: ["Choose your provider. For a company or other provider choose Other and enter the SMTP (outgoing) and IMAP (incoming) servers.", "Enter your email address and an app password (see below). Your normal password will not work for the big providers.", "Click Connect. NotchAI signs in to check the details. If sending works but the inbox cannot be opened it tells you why (for Gmail, IMAP must be switched on in Gmail settings)."] },
          { t: "h3", text: "Getting an app password" },
          { t: "table", head: ["Provider", "How"], rows: [
            ["Gmail", "Turn on 2-Step Verification, then create an App password at myaccount.google.com/apppasswords. Paste the 16 letters."],
            ["Outlook / Hotmail", "Create an App password in your Microsoft account security settings. Some work or school accounts do not allow this."],
            ["Yahoo", "Account security → Generate app password."],
            ["iCloud", "Create an app-specific password at appleid.apple.com."],
          ] },
          { t: "h3", text: "Send an email" },
          { t: "p", text: "Open the Compose tab: add recipients (separate several with commas), a subject and a message, and attach files with Attach files. The total size limit is 25 MB, and program and script files (such as .exe, .bat, .js) are refused because most mail servers block them. NotchAI sends through your own account, so the mail appears in your Sent folder." },
          { t: "h3", text: "Important emails" },
          { t: "p", text: "The Important tab reads your latest messages and sorts the ones that matter into groups: needs a reply, needs action, meetings, money, security, career, orders and delivery, and messages from people. Each message has a score and short reasons (for example “Written to you by a person”, “Asks you a question”, “Calendar invite attached”). Newsletters and promotions are pushed down. Turn on Show all to see everything." },
          { t: "p", text: "This sorting runs entirely on your PC. If you switch on Smarter sorting with AI, the sender, subject and the first 200 characters of up to 24 emails are sent to your AI provider for a second opinion. It is off by default, and the screen says when it is on." },
          { t: "h3", text: "Security" },
          { t: "ul", items: ["Passwords are encrypted with Windows data protection and stored only on your PC. The app window never receives them, and NotchAI's servers never see them.", "Connections use TLS. NotchAI refuses to fall back to unencrypted mail.", "Disconnecting an account deletes its saved password.", "You can connect up to five accounts."] },
        ],
      },
      {
        id: "share",
        title: "Shareable links",
        blocks: [
          { t: "p", text: "Turn a file into a short link. Create it from NotchDrop or Studio → Shared links." },
          { t: "ul", items: ["Choose how long it lasts: 1 hour, 24 hours, 7 days, 30 days or never.", "Add an optional password.", "Switch a link off, extend it or delete it at any time. Studio shows when it was opened.", "Links are short and carry a long random part, so they cannot be guessed. Programs and scripts are refused.", "Send to phone: scan the QR code to open a file on your phone."] },
          { t: "p", text: "Files are stored in a private, encrypted bucket. See the Privacy Policy for the full details." },
        ],
      },
    ],
  },
  {
    group: "Your desktop",
    sections: [
      {
        id: "dock",
        title: "macOS-style dock",
        blocks: [
          { t: "p", text: "Turn on the dock in Settings → Dock and the Windows taskbar tucks away. A floating dock appears at the bottom of the screen." },
          { t: "ul", items: ["It shows exactly the apps you pinned to the Windows taskbar, in the same order. Other running apps appear after a divider.", "Icons magnify under your pointer and show the app name. A dot marks running apps.", "Click to open or focus an app. Right-click for New window, Show in folder and Quit.", "Choose a style (snow and others) and drag the size slider to make the dock smaller or larger."] },
          { t: "note", text: "Turning the dock off, or quitting NotchAI, restores your taskbar to exactly how it was. If NotchAI ever closes unexpectedly, the taskbar is restored the next time it starts." },
        ],
      },
      {
        id: "tiles",
        title: "Tiles",
        blocks: [
          { t: "table", head: ["Tile", "What it does"], rows: [
            ["System", "Live CPU, memory and GPU usage with a history graph."],
            ["Weather", "Current conditions plus hourly and daily forecasts. Search a city or use your approximate location."],
            ["Now playing", "Control Spotify and browser media."],
            ["Calendar", "Your next meeting (connect a calendar's private iCal link in Settings → General)."],
            ["Reminders and To-do", "Quick capture by voice, with gentle nudges."],
            ["Timer and Clock", "Timers and a world clock."],
            ["Coffee", "Keeps your PC awake."],
            ["Calculator and Color picker", "Everyday helpers. The picker can pull any colour from the screen."],
            ["QR code", "Make a QR code for any text or link and save or copy it."],
            ["Wallpaper", "Pick a bundled wallpaper. It becomes your desktop and the notch recolours itself to match."],
            ["Clipboard, Notch Space, Voice memos, Search files", "See Files and capture."],
            ["Your pet", "A companion that sits inside the notch."],
            ["Build a tile", "Make your own tile with HTML. It runs in a sandbox."],
          ] },
        ],
      },
      {
        id: "pet",
        title: "Your pet and the morning hello",
        blocks: [
          { t: "ul", items: ["Your pet sits inside the expanded notch beside the ask bar. Click it to open its panel, where you can pat it, rename it, switch pets, add accessories and choose the left side, right side or hidden.", "It earns XP when you finish a focus timer, do a live read or complete a reminder, and levels up as you use NotchAI.", "Morning hello: the first time you wake, unlock or start your PC on a given morning (between 4 am and noon), the notch writes out a friendly “hello” with the date. Click it to dismiss. Turn it off in Settings → General → Morning hello."] },
        ],
      },
      {
        id: "appearance",
        title: "Themes and settings",
        blocks: [
          { t: "p", text: "Settings has seven tabs: General, Notch, Dock, AI & Voice, Teleprompter, Privacy and Shortcuts." },
          { t: "ul", items: ["Themes: Midnight, Graphite, Glass and Liquid glass, with five accent colours.", "Notch: choose which screen it appears on, calibrate its position over the camera, and decide what the idle notch shows.", "General: launch at login, calendar, morning hello and more.", "Privacy: hide from screen capture, save conversations, delete your data."] },
        ],
      },
    ],
  },
  {
    group: "Privacy and plans",
    sections: [
      {
        id: "privacy",
        title: "Privacy and security at a glance",
        blocks: [
          { t: "ul", items: ["Hide from screen capture: on by default, so the notch does not show up in screen shares or recordings.", "Microphone: only while the glow in the notch is on. “Hey Luma” detection is offline until the phrase is heard.", "Your own AI keys and email passwords are encrypted on your PC and are never sent to NotchAI.", "Your content is stored in your account on Amazon Web Services (US East), encrypted at rest, and is never used to train AI models.", "You can delete everything or your whole account from the app."] },
          { t: "p", text: "The full details are in the Privacy Policy and Terms of Use linked in the footer." },
        ],
      },
      {
        id: "plans",
        title: "Plans and limits",
        blocks: [
          { t: "table", head: ["Plan", "Daily limits", "Good for"], rows: [
            ["Free", "30 AI chats and 1,500 NotchDrop AI requests a day", "Trying everything, light use"],
            ["Pro", "5× Free: 150 AI chats, 7,500 NotchDrop AI requests", "Daily use, long PDFs, meetings and videos"],
            ["Enterprise", "20× Free", "Teams. Contact sales"],
          ] },
          { t: "p", text: "Every tile and feature is in every plan; plans change the daily AI limits. Manage or cancel Pro in Studio → Billing. Cancelling keeps Pro until the end of the paid period." },
        ],
      },
    ],
  },
  {
    group: "Help",
    sections: [
      {
        id: "troubleshooting",
        title: "Troubleshooting",
        blocks: [
          { t: "table", head: ["Problem", "Try this"], rows: [
            ["The notch is not visible", "Press Ctrl Alt H to show it. Check Settings → Notch that the right screen is selected, then recalibrate the position."],
            ["Windows says the installer is unsafe", "The installer is not code-signed yet. Click More info, then Run anyway."],
            ["The taskbar is missing", "Turn the dock off in Settings → Dock, or restart NotchAI. Both restore the taskbar."],
            ["“Hey Luma” does nothing", "Turn it on in Settings → AI & Voice and check Windows has an offline speech recognizer for your language. The Status line shows what is wrong."],
            ["No sound or text from the microphone", "Allow microphone access in Windows → Privacy & security → Microphone, and choose the right input device."],
            ["Mailbox says the password was not accepted", "Use an app password, not your normal password. Gmail and Yahoo need 2-Step Verification first."],
            ["Mailbox sends but cannot read the inbox", "Switch IMAP on in your email provider's settings, then remove the account and add it again."],
            ["4K is greyed out when recording", "4K is only offered on screens that really are 4K."],
            ["A dropped file shows an error", "Update to the latest version (the installer link on the website always has it). If it still fails, tell us the file type and the message."],
            ["A shortcut does nothing", "Another program may be using it. Check Settings → Shortcuts to see which ones registered."],
          ] },
        ],
      },
      {
        id: "faq",
        title: "FAQ",
        blocks: [
          { t: "h3", text: "Does it work on Mac or Linux?" },
          { t: "p", text: "Not yet. NotchAI is built for Windows 10 and 11." },
          { t: "h3", text: "Does it need a laptop with a notch?" },
          { t: "p", text: "No. It sits over any laptop's webcam. A calibration step in Settings aligns it with your camera." },
          { t: "h3", text: "Will my audience see the notch when I share my screen?" },
          { t: "p", text: "Not while Hide from screen capture is on, which is the default. The home screen shows a small note saying whether it is hidden or visible." },
          { t: "h3", text: "Is my email read by NotchAI?" },
          { t: "p", text: "No. Mail is fetched directly between your PC and your email provider. Nothing is sent to NotchAI. Only if you switch on Smarter sorting with AI are short excerpts sent to your chosen AI provider." },
          { t: "h3", text: "Where is my data stored, and how do I delete it?" },
          { t: "p", text: "In your account on AWS (US East). Delete content from Settings → Privacy, or delete the account from Studio → Account." },
          { t: "h3", text: "How do updates work?" },
          { t: "p", text: "Download the newest installer from the website and run it. It installs over your current version and keeps your settings." },
        ],
      },
    ],
  },
];
