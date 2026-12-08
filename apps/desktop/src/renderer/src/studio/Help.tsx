import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AudioLines,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CreditCard,
  FileUp,
  Keyboard,
  Lightbulb,
  MessageSquareText,
  NotebookPen,
  Palette,
  Rocket,
  ScrollText,
  Search,
  Shield,
  Sparkles,
  Video,
  Wrench,
} from "lucide-react";
import type { StudioSection } from "../../../shared/types";
import { Tile, type Tone } from "./ui";

/** In-app guide. Every statement here describes behaviour that exists in this build. */

type Go = (section: StudioSection, focus?: string) => void;

interface Topic {
  id: string;
  group: string;
  title: string;
  summary: string;
  tone: Tone;
  icon: ReactNode;
  /** Extra words for search. */
  keywords: string;
  body(go: Go): ReactNode;
}

const Keys = ({ k }: { k: string }) => (
  <>
    {k.split(" ").map((p, i) => (
      <kbd key={i} style={{ marginRight: 3 }}>
        {p}
      </kbd>
    ))}
  </>
);

const Tip = ({ children }: { children: ReactNode }) => (
  <div className="tip-box">
    <Lightbulb size={15} />
    <div>{children}</div>
  </div>
);

const Link = ({ onClick, children }: { onClick(): void; children: ReactNode }) => (
  <a
    href="#"
    onClick={(e) => {
      e.preventDefault();
      onClick();
    }}
    style={{ color: "#6cb4ff", textDecoration: "none" }}
  >
    {children}
  </a>
);

const Actions = ({ rows }: { rows: [string, string][] }) => (
  <div className="action-table">
    {rows.map(([a, b]) => (
      <div key={a}>
        <b>{a}</b>
        <span>{b}</span>
      </div>
    ))}
  </div>
);

const TOPICS: Topic[] = [
  {
    id: "start",
    group: "Getting started",
    title: "Welcome to NotchAI",
    summary: "What NotchAI is and where to begin.",
    tone: "blue",
    icon: <Rocket />,
    keywords: "intro overview begin first start tour walkthrough",
    body: (go) => (
      <>
        <p>
          NotchAI puts a small, smart notch at the top-centre of your screen, right under your webcam. From there you can read scripts while keeping eye contact, ask
          the AI assistant Luma anything, dictate notes, control music and drop files to convert, summarise or translate them.
        </p>
        <h3>Your first five minutes</h3>
        <ol className="steps">
          <li>
            Move your pointer to the top-centre of the screen, or press <Keys k="Ctrl Alt N" />. The notch opens.
          </li>
          <li>
            If the notch isn't lined up with your camera, open <Link onClick={() => go("settings")}>Settings → Notch &amp; camera</Link> and nudge it into place.
          </li>
          <li>
            Write or paste a script in <Link onClick={() => go("scripts")}>Scripts</Link> and press <b>Present</b>.
          </li>
          <li>
            Press <Keys k="Ctrl Alt A" /> and ask Luma a question out loud.
          </li>
          <li>Drag any file (a PDF, a photo, a recording) onto the notch and pick what to do with it.</li>
        </ol>
        <Tip>
          You can replay the guided walkthrough at any time from <Link onClick={() => go("account")}>Account → Walkthrough</Link>.
        </Tip>
      </>
    ),
  },
  {
    id: "notch",
    group: "Getting started",
    title: "The notch",
    summary: "Opening, closing, hiding and positioning.",
    tone: "graphite",
    icon: <Video />,
    keywords: "hover open close hide show screen display monitor calibrate camera position nook tabs music media now playing",
    body: (go) => (
      <>
        <p>The notch lives on the screen that has your webcam. Everything in NotchAI starts from it.</p>
        <h3>Open and close</h3>
        <ul>
          <li>
            <b>Hover</b> over the notch to open it (you can turn this off with <i>Open on hover</i> in Settings).
          </li>
          <li>
            Press <Keys k="Ctrl Alt N" /> to open or close it from anywhere.
          </li>
          <li>
            Press <Keys k="Ctrl Alt H" /> to hide NotchAI completely, and again to bring it back. The tray icon has the same option.
          </li>
        </ul>
        <h3>Line it up with your camera</h3>
        <p>
          In <Link onClick={() => go("settings")}>Settings → Notch &amp; camera</Link>, pick the screen (Automatic chooses your laptop's built-in display) and drag
          <i> Line up with camera</i> until the notch sits directly under the lens. <b>Center</b> resets it.
        </p>
        <h3>What's inside</h3>
        <ul>
          <li>
            <b>Now playing</b>: music from Spotify, your browser or any media app, with play/pause and skip.
          </li>
          <li>
            <b>Search bar</b>: type a question for Luma or a quick command such as “timer 5 min”.
          </li>
          <li>
            <b>Calendar</b>, <b>quick actions</b> (Teleprompter, Ask Luma, Quick note) and <b>Mirror</b>.
          </li>
        </ul>
        <p>
          You choose which of these appear. See <i>Customise the notch</i>.
        </p>
      </>
    ),
  },
  {
    id: "layout",
    group: "Getting started",
    title: "Customise the notch",
    summary: "Big search bar, date & time, or everything.",
    tone: "mint",
    icon: <Palette />,
    keywords: "layout preset widgets search bar clock date time 24 hour theme accent opacity liquid glass appearance tabs",
    body: (go) => (
      <>
        <p>
          Open <Link onClick={() => go("settings", "layout")}>Settings → Notch layout</Link>. Start with a style, then fine-tune individual pieces:
        </p>
        <Actions
          rows={[
            ["Everything", "Now playing, calendar, quick actions and mirror."],
            ["Big search bar", "Just a large Ask Luma bar."],
            ["Date & time", "A big clock with your calendar."],
            ["Search + music", "Search bar with now playing."],
          ]}
        />
        <p>
          Below the styles, switch each widget on or off: search bar (regular or large), now playing, big date &amp; time, calendar, quick actions, mirror and the
          NotchDrop tile. Changing a widget turns the style into <b>Custom</b>.
        </p>
        <h3>The closed notch</h3>
        <p>
          <i>Time in the closed notch</i> and <i>Date in the closed notch</i> show the time and date beside the camera when nothing is playing. <i>24-hour clock</i>{" "}
          switches the format.
        </p>
        <h3>Look and feel</h3>
        <p>
          In <b>Appearance</b> choose a theme (Midnight, Graphite, Glass or Liquid Glass), an accent colour for the voice glow, and the opacity. Liquid Glass
          needs <i>Hide from screen share &amp; recordings</i> turned on; until then it shows frosted glass.
        </p>
      </>
    ),
  },
  {
    id: "prompter",
    group: "Features",
    title: "Teleprompter & scripts",
    summary: "Read naturally while looking at the camera.",
    tone: "orange",
    icon: <ScrollText />,
    keywords: "script present read voice follow wpm pace speed countdown mirror text size alignment width highlight bold import txt md",
    body: (go) => (
      <>
        <p>Your script scrolls right under your webcam, so viewers see you looking at them while you read.</p>
        <h3>Write a script</h3>
        <ol className="steps">
          <li>
            Open <Link onClick={() => go("scripts")}>Scripts</Link> and press <b>+</b>, or import a <b>.txt</b> / <b>.md</b> file.
          </li>
          <li>Type a title, then click the body and write. Leave a blank line between paragraphs. Changes save automatically.</li>
          <li>
            Wrap words in <b>**double asterisks**</b> to highlight them while you read.
          </li>
          <li>
            Press <b>Present</b>. The teleprompter starts in the notch.
          </li>
        </ol>
        <h3>While presenting</h3>
        <Actions
          rows={[
            ["Ctrl Alt P", "Start or stop the teleprompter with your current script."],
            ["Ctrl Alt Space", "Pause or resume."],
            ["Ctrl Alt ↑ / ↓", "Faster or slower by 10 words per minute."],
          ]}
        />
        <h3>Voice follow</h3>
        <p>
          With <i>Voice follow</i> on, the script scrolls as you speak, waits when you pause and catches up if you skip ahead. It uses your microphone only while the
          teleprompter is running. Turn it off to scroll at a fixed pace instead (set in the script's meta line or in Settings → Teleprompter).
        </p>
        <h3>Other options</h3>
        <p>Text size, left or centre alignment, compact or wide, a 3 or 5 second countdown, and mirrored text for beam-splitter teleprompter glass.</p>
        <Tip>The reading time under the title is an estimate at your chosen pace. Pick 120, 140 or 160 wpm right there.</Tip>
      </>
    ),
  },
  {
    id: "luma",
    group: "Features",
    title: "Ask Luma (AI chat)",
    summary: "Questions, screen context, modes and commands.",
    tone: "indigo",
    icon: <MessageSquareText />,
    keywords: "ai assistant chat question ask luma screen context screenshot mode general creator work developer study interview history continue",
    body: (go) => (
      <>
        <p>Luma is the assistant inside the notch. Ask out loud or type.</p>
        <ul>
          <li>
            <b>Speak:</b> press <Keys k="Ctrl Alt A" />, talk, and Luma answers when you stop.
          </li>
          <li>
            <b>Type:</b> open the notch and use the search bar, or the Ask Luma button.
          </li>
          <li>
            <b>Follow-ups</b> keep the conversation going. Answers can be copied or saved to Notes.
          </li>
        </ul>
        <h3>Screen Context</h3>
        <p>
          Turn on the <b>eye</b> button in the chat and Luma sees a screenshot of the screen under your pointer each time you send, so you can ask “what does this error
          mean?” or “summarise this page”. It's off until you turn it on, and a small eye marks every question that was sent with a screenshot.
        </p>
        <h3>Modes</h3>
        <p>
          General, Creator, Work, Developer, Study and Interview practice change how Luma answers. Switch from the notch or in{" "}
          <Link onClick={() => go("settings")}>Settings → Voice &amp; AI</Link>.
        </p>
        <h3>Instant commands</h3>
        <p>These run on your PC straight away, typed or spoken, with any AI provider:</p>
        <Actions
          rows={[
            ["“Set a timer for 5 minutes”", "Starts a timer in the notch."],
            ["“Note that the demo moved to Friday”", "Saves a note. “Save this” saves Luma's last answer."],
            ["“Play lofi beats on Spotify”", "Plays music; “Pause the music” pauses it."],
            ["“Open Calculator”", "Opens an app. “Open my notes” opens Notes."],
          ]}
        />
        <h3>History</h3>
        <p>
          With <i>Save Luma conversations</i> on, chats are kept on this PC. Find them in <Link onClick={() => go("history")}>History</Link> and press{" "}
          <b>Continue in notch</b> to pick one up again.
        </p>
      </>
    ),
  },
  {
    id: "voice",
    group: "Features",
    title: "Voice & “Hey Luma”",
    summary: "Hands-free wake word and spoken language.",
    tone: "pink",
    icon: <AudioLines />,
    keywords: "voice microphone wake word hey luma speech language transcribe dictation",
    body: (go) => (
      <>
        <h3>“Hey Luma”</h3>
        <p>
          Turn on <Link onClick={() => go("settings", "wake")}>Settings → “Hey Luma”</Link> and say <i>“Hey Luma, set a timer for 10 minutes”</i>. Listening for the
          wake phrase uses Windows' built-in offline speech recognition: it happens entirely on this PC and nothing is sent anywhere until you say it. The status
          row shows whether it's listening.
        </p>
        <h3>Spoken language</h3>
        <p>
          Choose your language in <Link onClick={() => go("settings")}>Settings → Voice &amp; AI</Link>. It's used for voice follow, Ask Luma by voice and
          dictation.
        </p>
        <h3>When the microphone is used</h3>
        <p>
          Only while the glow is on: during voice follow, a spoken question or dictation. Audio is streamed to Amazon Transcribe for the words and is not recorded or
          stored.
        </p>
      </>
    ),
  },
  {
    id: "notes",
    group: "Features",
    title: "Quick notes",
    summary: "Dictate a thought from anywhere.",
    tone: "yellow",
    icon: <NotebookPen />,
    keywords: "notes dictate dictation quick note export save answer",
    body: (go) => (
      <>
        <ol className="steps">
          <li>
            Press <Keys k="Ctrl Alt J" /> anywhere.
          </li>
          <li>Just start talking. The note is saved when you stop.</li>
          <li>
            Find it in <Link onClick={() => go("notes")}>Notes</Link>, where you can search, copy, delete or <b>Export</b> all notes.
          </li>
        </ol>
        <p>Notes also come from Luma (“Save this”, or the save button on an answer) and from typed “note that …” commands. Each note shows where it came from.</p>
      </>
    ),
  },
  {
    id: "drop",
    group: "Features",
    title: "NotchDrop: work with files",
    summary: "Drop a file to convert, summarise, translate or ask.",
    tone: "teal",
    icon: <FileUp />,
    keywords: "drop drag file pdf image photo video audio zip word excel docx xlsx convert compress ocr summarise summarize translate transcribe subtitles background remove extract tables chat document",
    body: (go) => (
      <>
        <ol className="steps">
          <li>Drag one or more files onto the notch. It opens as a drop zone. You can also open the notch and choose a file, or drop selected text.</li>
          <li>NotchDrop identifies each file by its contents (not just its extension) and shows the actions that fit.</li>
          <li>Pick an action, adjust its options and press Run. You can cancel at any time.</li>
          <li>
            Open the result, show it in its folder, save a copy elsewhere, or copy text answers. Files are saved to <b>Downloads\NotchAI</b> unless you{" "}
            <Link onClick={() => go("settings", "notchdrop")}>choose another folder</Link>.
          </li>
        </ol>
        <h3>Images</h3>
        <Actions
          rows={[
            ["Enhance image", "Sharper, cleaner copy, optional 2× / 4× upscale and noise reduction."],
            ["Compress image", "Smaller file at the quality and size you pick."],
            ["Convert format", "PNG, JPG or WEBP."],
            ["Remove background", "Cuts out the subject on this PC and saves a transparent PNG."],
            ["Extract text (OCR)", "Reads text in the image on this PC."],
            ["Create PDF", "One page per image, in the order you dropped them."],
          ]}
        />
        <h3>PDFs</h3>
        <Actions
          rows={[
            ["Summarise PDF", "Key points, names, dates, action items and an executive summary, with page references."],
            ["Ask AI about this PDF", "Chat with the document. Answers cite page numbers."],
            ["Translate PDF", "A translated PDF that keeps headings, paragraphs and pages."],
            ["Extract text", "Text in reading order. Scanned pages are read with OCR."],
            ["Convert PDF", "To Word (DOCX), plain text, or page images (PNG/JPG)."],
            ["Extract tables", "Finds tables and exports them to Excel or CSV."],
            ["Extract images", "Saves the pictures embedded in the PDF."],
            ["Compress PDF", "Lossless (keeps text) or strong (pages become images)."],
          ]}
        />
        <h3>Documents & spreadsheets</h3>
        <Actions
          rows={[
            ["Summarise / Ask AI", "Summaries and document chat for Word, text and similar files."],
            ["Translate", "Translated copy as Word, PDF or text."],
            ["Rewrite professionally", "Professional, concise, friendly or formal tone."],
            ["Extract key information", "Pulls out the important facts."],
            ["Compare documents", "Drop two or more: what's the same, what's different and what conflicts."],
            ["Convert", "Documents to PDF, Word or text; spreadsheets to CSV or Excel."],
          ]}
        />
        <h3>Audio & video</h3>
        <Actions
          rows={[
            ["Transcribe", "Timestamped transcript, optionally with speakers identified."],
            ["Summarise", "Summary, discussion points, action items and key timestamps. Video can also look at frames."],
            ["Key points / Translate", "Important points with timestamps, or a translated transcript."],
            ["Generate subtitles", "Timed SRT subtitles from the speech."],
            ["Extract audio / frames", "Audio as MP3 or WAV; frames as a thumbnail, every N seconds or at set times."],
            ["Convert", "Audio to MP3, WAV, FLAC, M4A or OGG; video to MP4, WEBM, MOV, MKV or GIF at the resolution you choose."],
          ]}
        />
        <h3>ZIP archives</h3>
        <Actions
          rows={[
            ["Inspect contents", "Files, types, sizes and folders without extracting."],
            ["Extract ZIP", "Safely unpacks into a new folder."],
            ["Search files", "Find a file by name or text inside."],
            ["Summarise contents", "Reads the documents inside and gives an overview. Nothing is run."],
          ]}
        />
        <h3>What stays on your PC</h3>
        <p>
          Image work, PDF text extraction, OCR, conversions, ZIP handling and background removal run on this PC. Summaries, translation, Q&amp;A and transcription
          send the file's text or audio to the AI model or Amazon Transcribe. NotchDrop asks first, unless you turn off <i>Ask before using the cloud</i>.
        </p>
        <Tip>
          The first background removal downloads a 44 MB model, and the first OCR in a language downloads its language data. Both are kept for next time. Up to 20
          files can be dropped at once.
        </Tip>
      </>
    ),
  },
  {
    id: "calendar",
    group: "Features",
    title: "Calendar",
    summary: "See your next event in the notch.",
    tone: "red",
    icon: <CalendarDays />,
    keywords: "calendar ics ical google outlook icloud event meeting",
    body: (go) => (
      <>
        <ol className="steps">
          <li>Copy your calendar's private iCal (.ics) address (see below).</li>
          <li>
            Paste it in <Link onClick={() => go("settings", "calendar")}>Settings → Calendar</Link> and press <b>Add</b>.
          </li>
          <li>Your next event appears in the notch. Add as many calendars as you like.</li>
        </ol>
        <Actions
          rows={[
            ["Google Calendar", "Settings → your calendar → Integrate calendar → “Secret address in iCal format”."],
            ["Outlook / Microsoft 365", "Settings → Calendar → Shared calendars → Publish a calendar → ICS link."],
            ["iCloud", "Calendar app → share calendar → Public Calendar → copy the link."],
          ]}
        />
        <p>Links are stored encrypted on this PC and only used to read your events.</p>
      </>
    ),
  },
  {
    id: "mirror",
    group: "Features",
    title: "Mirror",
    summary: "Check how you look before a call.",
    tone: "purple",
    icon: <Sparkles />,
    keywords: "mirror camera webcam preview check look",
    body: () => (
      <>
        <p>
          Open the notch and press <b>Mirror</b> to see a live preview from your webcam, handy before a call or recording. The camera is used only while the mirror
          is open. If you don't see the Mirror button, turn it on in Settings → Notch layout.
        </p>
      </>
    ),
  },
  {
    id: "ai",
    group: "Account & privacy",
    title: "AI models & your own keys",
    summary: "Use NotchAI's models or bring your own key.",
    tone: "indigo",
    icon: <Sparkles />,
    keywords: "ai model provider key api byok anthropic claude openai gpt gemini ollama lm studio groq openrouter bedrock",
    body: (go) => (
      <>
        <p>
          By default Luma and NotchDrop use <b>NotchAI</b>, which runs on Amazon Bedrock through your account. There's nothing to set up.
        </p>
        <p>
          To use your own provider, open <Link onClick={() => go("settings", "ai")}>Settings → AI model</Link> and choose Anthropic Claude, OpenAI, Google Gemini or any
          OpenAI-compatible server (Ollama, LM Studio, Groq, OpenRouter…). Paste your API key and pick a model. Requests then go straight from this PC to that
          provider.
        </p>
        <p>API keys stay on this PC and are never synced to your account.</p>
        <Tip>
          Use <b>Test connection</b> in Settings → Voice &amp; AI to check that the NotchAI cloud is reachable.
        </Tip>
      </>
    ),
  },
  {
    id: "privacy",
    group: "Account & privacy",
    title: "Privacy & your data",
    summary: "Screen sharing, microphone and deleting data.",
    tone: "blue",
    icon: <Shield />,
    keywords: "privacy screen share recording zoom teams meet obs hide capture microphone delete data history",
    body: (go) => (
      <>
        <ul>
          <li>
            <b>Hide from screen share &amp; recordings</b>: Teams, Zoom, Meet, OBS and screenshots won't see the notch. Only you will.
          </li>
          <li>
            <b>Microphone</b>: used only while the glow is on. Audio is streamed for transcription and never recorded or stored.
          </li>
          <li>
            <b>Screen Context</b> in Ask Luma sends a screenshot only when you've turned it on, and only with the question you send.
          </li>
          <li>
            <b>Save Luma conversations</b>: kept on this PC. Turning it off deletes saved conversations.
          </li>
          <li>
            <b>Delete everything</b> (<Link onClick={() => go("settings")}>Settings → Privacy</Link>) removes every script, note, conversation, setting, API key
            and calendar link on this PC.
          </li>
          <li>
            To delete your account and everything saved to it on all devices, use <Link onClick={() => go("account")}>Account → Delete account</Link>.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "sync",
    group: "Account & privacy",
    title: "Account & sync",
    summary: "Your scripts and notes on every PC.",
    tone: "blue",
    icon: <Cloud />,
    keywords: "account sign in sign out sync cloud devices password security activity",
    body: (go) => (
      <>
        <p>
          Scripts, notes, conversations and appearance settings are saved to your account and follow you to any PC you sign in on. API keys and calendar links stay on
          the PC where you added them.
        </p>
        <p>
          <Link onClick={() => go("account")}>Account</Link> shows the sync status (press <b>Sync now</b> to force it), recent security activity such as sign-ins, and
          lets you sign out or delete your account. If you see activity you don't recognise, change your password from the sign-in page.
        </p>
      </>
    ),
  },
  {
    id: "billing",
    group: "Account & privacy",
    title: "Billing & plans",
    summary: "Free, Pro and Enterprise.",
    tone: "green",
    icon: <CreditCard />,
    keywords: "billing plan pro enterprise free upgrade subscribe payment razorpay cancel renew price limits",
    body: (go) => (
      <>
        <Actions
          rows={[
            ["Free", "Everything in NotchAI with standard daily AI limits."],
            ["Pro", "Higher daily limits for Luma, NotchDrop AI tasks and voice. Monthly or yearly."],
            ["Enterprise", "For teams, with the highest limits. Contact sales to set it up."],
          ]}
        />
        <h3>Upgrade</h3>
        <ol className="steps">
          <li>
            Open <Link onClick={() => go("billing")}>Billing</Link>, choose monthly or yearly and press <b>Upgrade to Pro</b>.
          </li>
          <li>Razorpay's secure checkout opens in your browser. Complete the payment there.</li>
          <li>Come back to NotchAI. Your plan updates automatically within a few seconds of the payment going through.</li>
        </ol>
        <h3>Cancel</h3>
        <p>
          Press <b>Cancel plan</b> on the Billing page. You keep Pro until the end of the period you've paid for, then return to Free. Nothing is deleted.
        </p>
        <h3>If a payment fails</h3>
        <p>Razorpay retries the renewal automatically. Billing shows the status, and Pro stays active for a short grace period while it retries.</p>
      </>
    ),
  },
  {
    id: "shortcuts",
    group: "Reference",
    title: "Keyboard shortcuts",
    summary: "Every shortcut, live from this PC.",
    tone: "gray",
    icon: <Keyboard />,
    keywords: "keyboard shortcut hotkey ctrl alt keys",
    body: () => <ShortcutList />,
  },
  {
    id: "trouble",
    group: "Reference",
    title: "Troubleshooting",
    summary: "Fixes for common problems.",
    tone: "red",
    icon: <Wrench />,
    keywords: "problem issue fix not working error offline shortcut in use microphone drop drag",
    body: (go) => (
      <>
        <h3>The notch isn't under my camera</h3>
        <p>
          Settings → Notch &amp; camera: pick the right screen and use <i>Line up with camera</i>.
        </p>
        <h3>A shortcut doesn't work</h3>
        <p>
          Another app may already use it. <Link onClick={() => go("help", "shortcuts")}>Keyboard shortcuts</Link> marks those as <i>in use</i>. Close the
          other app or change its shortcut, then restart NotchAI.
        </p>
        <h3>“AI server offline”</h3>
        <p>
          The sidebar shows whether NotchAI's AI services are reachable. Check your internet connection, then use <b>Test connection</b> in Settings → Voice &amp; AI.
          If you use your own key, check it in Settings → AI model.
        </p>
        <h3>Voice isn't picked up</h3>
        <p>Make sure Windows allows microphone access for desktop apps (Windows Settings → Privacy &amp; security → Microphone) and the spoken language is right.</p>
        <h3>A dropped file shows no actions</h3>
        <p>
          The file may be damaged, password-protected or a type NotchDrop doesn't handle (folders and programs are refused). The notch explains why under the file
          name.
        </p>
        <h3>NotchDrop left files behind</h3>
        <p>
          Settings → NotchDrop → <b>Temporary files → Clear</b> removes anything left over after a crash.
        </p>
        <h3>“Daily limit reached”</h3>
        <p>
          Limits reset every day. <Link onClick={() => go("billing")}>Pro</Link> raises them.
        </p>
      </>
    ),
  },
];

function ShortcutList() {
  const [list, setList] = useState<{ accelerator: string; label: string; registered: boolean }[]>([]);
  useEffect(() => {
    void window.notch.system.shortcuts().then(setList);
  }, []);
  return (
    <>
      <p>These work anywhere in Windows while NotchAI is running.</p>
      <div className="action-table">
        {list.map((k) => (
          <div key={k.accelerator}>
            <b>
              {k.accelerator
                .replace("Control", "Ctrl")
                .split("+")
                .map((p) => (
                  <kbd key={p} style={{ marginRight: 3 }}>
                    {p === "Up" ? "↑" : p === "Down" ? "↓" : p}
                  </kbd>
                ))}
            </b>
            <span>
              {k.label}
              {!k.registered && <span style={{ color: "#ff6b6f" }}> · in use by another app</span>}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

export function HelpPage({ topic, onOpen }: { topic?: string; onOpen: Go }) {
  const [id, setId] = useState(TOPICS.some((t) => t.id === topic) ? topic! : "start");
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (topic && TOPICS.some((t) => t.id === topic)) setId(topic);
  }, [topic]);
  const q = query.trim().toLowerCase();
  const list = useMemo(() => (q ? TOPICS.filter((t) => `${t.title} ${t.summary} ${t.keywords}`.toLowerCase().includes(q)) : TOPICS), [q]);
  const index = TOPICS.findIndex((t) => t.id === id);
  const current = TOPICS[index] ?? TOPICS[0];
  const groups = [...new Set(list.map((t) => t.group))];
  const go: Go = (section, focus) => {
    if (section === "help") {
      if (focus) setId(focus);
      return;
    }
    onOpen(section, focus);
  };
  const prev = TOPICS[index - 1];
  const next = TOPICS[index + 1];

  return (
    <div className="split">
      <section className="list-pane help-pane">
        <header className="pane-head">
          <h2>Help</h2>
        </header>
        <label className="search">
          <Search size={14} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search the guide" />
        </label>
        <div className="list">
          {groups.map((g) => (
            <div key={g}>
              <div className="help-group-label">{g}</div>
              {list
                .filter((t) => t.group === g)
                .map((t) => (
                  <button key={t.id} className={`list-item ${t.id === current.id ? "on" : ""}`} onClick={() => setId(t.id)} style={{ width: "100%" }}>
                    <Tile tone={t.tone} size={22}>
                      {t.icon}
                    </Tile>
                    <span className="li-title">{t.title}</span>
                  </button>
                ))}
            </div>
          ))}
          {!list.length && <div className="empty-hint">Nothing matches “{query}”. Try a feature name like “PDF”, “timer” or “calendar”.</div>}
        </div>
      </section>
      <section className="editor-pane">
        <div className="doc-top" />
        <div className="doc-scroll" key={current.id}>
          <article className="doc article">
            <div className="article-head">
              <Tile tone={current.tone} size={40}>
                {current.icon}
              </Tile>
              <h1>{current.title}</h1>
            </div>
            <p className="article-lead">{current.summary}</p>
            {current.body(go)}
            {current.id === "start" && (
              <div className="help-cards">
                {TOPICS.filter((t) => t.id !== "start")
                  .slice(0, 8)
                  .map((t) => (
                    <button key={t.id} className="help-card" onClick={() => setId(t.id)}>
                      <Tile tone={t.tone} size={30}>
                        {t.icon}
                      </Tile>
                      <div>
                        <b>{t.title}</b>
                        <small>{t.summary}</small>
                      </div>
                    </button>
                  ))}
              </div>
            )}
            <nav className="article-nav">
              {prev ? (
                <button className="btn" onClick={() => setId(prev.id)}>
                  <ChevronLeft size={14} /> {prev.title}
                </button>
              ) : (
                <span />
              )}
              {next && (
                <button className="btn" onClick={() => setId(next.id)}>
                  {next.title} <ChevronRight size={14} />
                </button>
              )}
            </nav>
          </article>
        </div>
      </section>
    </div>
  );
}
