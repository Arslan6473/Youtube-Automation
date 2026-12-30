import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
export const metadata: Metadata = { title: "Privacy policy" };

export default function Privacy() {
  return <LegalPage title="Privacy policy" updated="30 December 2026">
    <p>Cartoon Factory is a private tool its owner uses to make short animated videos and publish them to the owner&apos;s own YouTube channels. It is not offered to the public.</p>
    <h2>What we access</h2>
    <ul>
      <li>The email address you sign in with, to identify your account.</li>
      <li>When you connect a YouTube channel, Google gives the app permission to upload videos to that channel and to read its name and the status of its videos. Nothing else in your Google account is read.</li>
      <li>API keys you paste in (for example a Gemini key), used only to write and voice your own videos.</li>
    </ul>
    <h2>How we use it</h2>
    <p>Google user data is used only to upload the videos you approve to the channel you connected and to show you their upload status. It is never sold, never used for advertising, never shared with anyone else and never used to train AI models. Cartoon Factory&apos;s use of information received from Google APIs adheres to the <a className="underline" href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.</p>
    <h2>How it is stored</h2>
    <p>Google sign-in tokens and API keys are encrypted on the server and never sent to the browser. Rendered videos are stored only until they are uploaded to YouTube, then deleted.</p>
    <h2>Removing your data</h2>
    <p>Disconnect a channel or delete it in the app to remove its tokens and data. You can also revoke the app&apos;s access at any time at <a className="underline" href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</a>.</p>
    <h2>Contact</h2>
    <p>Questions go to the support email shown on Google&apos;s sign-in screen for this app.</p>
  </LegalPage>;
}
