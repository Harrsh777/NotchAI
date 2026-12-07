import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";
import { SITE } from "@/lib/site";

export const metadata: Metadata = { title: "Privacy Policy", description: "What NotchAI collects, why, where it is stored and how you can delete it." };

const contact = SITE.contactEmail ? `Email us at ${SITE.contactEmail}.` : "Use the contact details listed on this website.";

export default function Privacy() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Privacy Policy"
      intro="This policy explains what the NotchAI app and this website collect, why, where it is stored and how you can delete it. Last updated 7 December 2026."
      sections={[
        { h: "Your account", p: "To use NotchAI you create an account with your email address and a password. Passwords are handled by Amazon Cognito and are stored only as salted hashes; we never see or store your password in plain text. We use your email to verify your account, to let you reset your password, and to contact you about your account." },
        { h: "Content you create", p: "Your scripts, notes, Luma conversations and appearance settings are saved to your account in Amazon Web Services (US East, N. Virginia) so they follow you to any PC you sign in on. They are encrypted at rest and are only accessible when signed in to your account. Each account's data is kept separate from every other account. Turning off “Save Luma conversations” stops conversations from being saved and deletes the saved ones." },
        { h: "Microphone and voice", p: "The microphone is used only while the glow in the notch is on (teleprompter voice follow, Ask Luma, quick notes, and “Hey Luma” if you turn it on). “Hey Luma” detection runs entirely on your PC using Windows speech recognition, and nothing leaves your PC until the phrase is heard. While the microphone is active for a feature, audio is streamed to Amazon Transcribe to produce live text. We do not record or store your audio." },
        { h: "AI answers", p: "When you ask Luma a question, your message and the recent conversation are sent to Amazon Bedrock to generate an answer. Our logs record only technical details such as the model used, the number of tokens and how long the request took. They do not record what you asked or what Luma answered. If you choose to connect your own Anthropic, OpenAI, Google Gemini or compatible provider, your messages go directly from your PC to that provider under their terms, and your API key is stored encrypted on your PC with Windows data protection; it is never sent to us." },
        { h: "Security activity log (audit log)", p: "To keep accounts safe and detect abuse, we keep an audit log of account and security events: sign-up, email verification, successful and failed sign-ins, signing the desktop app in, sign-out, password resets, use of chat and voice (only that it happened, with the model and size), cloud syncs, data deletions and account deletion. Each entry records the time, the event, your IP address and your device's browser or app identifier. It never contains your password, your content, or what you said or asked. You can see your own recent activity in the app under Account. Entries are kept for up to 400 days and then removed automatically. Because this log exists for security, it is kept after you delete your account until it expires." },
        { h: "Calendar and other data on your PC", p: "If you connect a calendar by pasting its private iCal link, the link is stored encrypted on your PC and the app reads your events directly from your calendar provider. The link and the events are not sent to us. Display placement, startup options and API keys stay on your PC and are not synced." },
        { h: "This website", p: "The website does not use cookies, advertising or analytics trackers, and it stores nothing in your browser. Like any host, our hosting provider (Vercel) keeps standard technical request logs such as IP address and page requested." },
        { h: "Who processes your data", p: "We use Amazon Web Services (Cognito, Lambda, DynamoDB, Bedrock, Transcribe, CloudWatch) to run NotchAI and Vercel to host this website. We do not sell your data and we do not use your content to train AI models." },
        { h: "Keeping and deleting your data", p: "You can delete everything in your account from Settings → Privacy, or delete your account entirely from Account → Delete account, which removes your account and all content saved to it. Encrypted backups of deleted content can persist for up to 35 days before they expire. Logs are kept as described above." },
        { h: "Your rights", p: "Depending on where you live, you may have the right to access, correct, export or delete your personal data, or to object to how it is used. Most of this is available directly in the app. For anything else, or to ask a question about this policy, contact us. " + contact },
        { h: "Changes", p: "If we change this policy in a way that matters, we will update the date above and, for significant changes, tell you in the app or by email." },
      ]}
    />
  );
}
