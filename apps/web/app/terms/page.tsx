import type { Metadata } from "next";
import Link from "next/link";
import { DocPage, ISSUES, REPO, Section } from "@/components/DocPage";

export const metadata: Metadata = {
  title: "Terms of Service · Drawlet",
  description: "The rules for using the hosted Drawlet, in plain words.",
};

export default function Terms() {
  return (
    <DocPage
      title="Terms of Service"
      updated="December 28, 2026"
      intro="The rules for using the hosted Drawlet at drawlet.vercel.app, in plain words."
    >
      <Section id="agreement" title="Agreement">
        <p>
          By creating an account or using Drawlet, you agree to these terms and have read the <Link href="/privacy">Privacy Policy</Link>. If you do not agree, please do not use it.
        </p>
      </Section>

      <Section id="service" title="The service">
        <p>
          Drawlet is a shared whiteboard with an AI assistant. It is a free, independent project, not made by or affiliated with Google or OpenAI. The source code is public on <a href={REPO} target="_blank" rel="noreferrer">GitHub</a>.
        </p>
      </Section>

      <Section id="account" title="Your account">
        <ul>
          <li>You must be at least 16 and use an email address you control.</li>
          <li>Keep your password and devices secure. You are responsible for what happens under your account.</li>
        </ul>
      </Section>

      <Section id="content" title="Your content">
        <ul>
          <li>What you draw, write and upload stays yours. Drawlet uses it only to run the service.</li>
          <li>Only add content you have the right to share. Others in the room can see, change and copy it.</li>
          <li>You decide who gets a room&rsquo;s code and password.</li>
        </ul>
      </Section>

      <Section id="assistant" title="The assistant and your OpenAI key">
        <ul>
          <li>The assistant runs on your own OpenAI key, and <strong>OpenAI bills you</strong> for it. Set a spending limit on your OpenAI account if you want one.</li>
          <li>Its drawings, reviews and answers <strong>can be wrong</strong>. Check them before relying on them.</li>
          <li>It only proposes changes to the board. You choose what to accept.</li>
        </ul>
      </Section>

      <Section id="acceptable-use" title="Acceptable use">
        <p>Do not use Drawlet to:</p>
        <ul>
          <li>break the law, or infringe anyone&rsquo;s rights or privacy;</li>
          <li>share illegal, abusive or malicious content, or harass anyone;</li>
          <li>get into rooms or accounts you were not invited to;</li>
          <li>attack or overload the service, or get around its limits.</li>
        </ul>
        <p>Rooms and accounts that do may be removed.</p>
      </Section>

      <Section id="availability" title="Availability and warranty">
        <p>
          Drawlet runs on free hosting. It may be slow to wake up, unavailable, changed or shut down at any time, so export anything you need to keep. It is provided <strong>&ldquo;as is&rdquo;</strong>, without warranties of any kind, as far as the law allows.
        </p>
      </Section>

      <Section id="liability" title="Liability">
        <p>
          As far as the law allows, the people behind Drawlet are not liable for lost data, profits or business, or any indirect loss from using it. Where liability cannot be excluded, it is limited to what you paid to use Drawlet, which is nothing.
        </p>
      </Section>

      <Section id="changes" title="Ending and changes">
        <p>
          You can stop using Drawlet at any time and <Link href="/privacy#choices">ask for your account to be deleted</Link>. These terms may change, and the date at the top will change with them. Questions go to the <a href={ISSUES} target="_blank" rel="noreferrer">issue tracker</a>.
        </p>
      </Section>
    </DocPage>
  );
}
