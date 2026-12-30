import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
export const metadata: Metadata = { title: "Terms of service" };

export default function Terms() {
  return <LegalPage title="Terms of service" updated="30 December 2026">
    <p>Cartoon Factory is a private tool for its owner. By connecting a YouTube channel you confirm it is your own channel and that you may publish to it.</p>
    <h2>Your content</h2>
    <p>You review every video before it is published and you are responsible for what is published on your channel. Videos must follow the <a className="underline" href="https://www.youtube.com/t/terms">YouTube Terms of Service</a> and YouTube&apos;s Community Guidelines.</p>
    <h2>Google services</h2>
    <p>Uploading uses the YouTube API Services, so the <a className="underline" href="https://www.youtube.com/t/terms">YouTube Terms of Service</a> and the <a className="underline" href="https://policies.google.com/privacy">Google Privacy Policy</a> apply as well. How your data is handled is described in our <a className="underline" href="/privacy">privacy policy</a>.</p>
    <h2>No warranty</h2>
    <p>The tool is provided as is, without any guarantee that it is always available or error free.</p>
  </LegalPage>;
}
