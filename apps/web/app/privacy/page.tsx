import type { Metadata } from "next";
import { DocPage, ISSUES, REPO, Section } from "@/components/DocPage";

export const metadata: Metadata = {
  title: "Privacy Policy · Drawlet",
  description: "What Drawlet stores, why, who else sees it, and how to have it deleted.",
};

// every statement here should be checkable against the code: change one, change the other
export default function Privacy() {
  return (
    <DocPage
      title="Privacy Policy"
      updated="December 28, 2026"
      intro="What the hosted Drawlet at drawlet.vercel.app stores, who else sees it, and how to have it deleted. A copy someone else runs is theirs, and their policy applies to it."
    >
      <Section id="summary" title="The short version">
        <ul>
          <li>Drawlet stores your account, your rooms, what is drawn in them and the assistant chat, so they are there when you come back.</li>
          <li><strong>A room is shared.</strong> Everyone who can open it sees the board and the chat. Set a password on any room that should be private.</li>
          <li>The assistant runs only when someone asks it something, on that person&rsquo;s own OpenAI key.</li>
          <li>No ads, no analytics trackers, and your data is not sold or used to train AI models.</li>
        </ul>
      </Section>

      <Section id="stored" title="What Drawlet stores">
        <ul>
          <li><strong>Your account:</strong> your name, email address and a salted hash of your password, never the password itself.</li>
          <li><strong>If you use Google:</strong> Google shares your name, email address and profile picture. Drawlet keeps only the name and email. It gets no access to your Gmail, Drive or anything else.</li>
          <li><strong>Your rooms:</strong> their names, codes and passwords. A room password is stored as a hash, plus an encrypted copy so the owner can look it up.</li>
          <li><strong>What is drawn:</strong> every change to a board, with who made it and when. Erasing a shape removes it from the board, but the change stays in the room&rsquo;s saved history.</li>
          <li><strong>Images and videos</strong> you add. These are stored with Cloudinary, and anyone who has a file&rsquo;s link can open it.</li>
          <li><strong>The assistant chat:</strong> messages and replies in each room.</li>
          <li><strong>Your OpenAI key,</strong> if you add one, encrypted (AES-256-GCM). Only its last four characters are ever shown.</li>
          <li><strong>Assistant usage:</strong> the kind of request, the model, token counts, estimated cost and time, so Settings can show your usage.</li>
        </ul>
      </Section>

      <Section id="browser" title="Cookies and your browser">
        <p>
          Drawlet keeps your sign-in, name, theme, recent stickers and access to rooms you joined in your browser&rsquo;s local storage. A sign-in lasts 30 days or until you sign out. The only cookie is a short one, up to 10 minutes, that protects a Google sign-in from forgery.
        </p>
      </Section>

      <Section id="rooms" title="Who can see a room">
        <p>
          Anyone signed in to Drawlet can open a room that <strong>has no password</strong>, if they have its code or link. Both are random, so they can&rsquo;t be guessed, but anyone you send them to can pass them on. A room with a password can be opened only by its owner and people who enter the password. People in a room can see each other&rsquo;s names, and anything they see they can copy.
        </p>
      </Section>

      <Section id="others" title="Who else handles it">
        <ul>
          <li><strong>OpenAI</strong> receives your request, a text description of the board and recent chat in that room, including what others wrote there, when you ask the assistant. It is sent with your own key, under OpenAI&rsquo;s terms.</li>
          <li><strong>Vercel</strong> hosts the website, <strong>Render</strong> hosts the server and <strong>Neon</strong> hosts the database.</li>
          <li><strong>Cloudinary</strong> stores uploaded images and videos.</li>
          <li><strong>Brevo</strong> delivers sign-up and password emails.</li>
          <li><strong>Google</strong> handles sign-in, if you choose it.</li>
        </ul>
        <p>
          These hosts may record your IP address, as any web host does. Drawlet&rsquo;s own server logs record errors and assistant requests by account and room number. Your data goes to no one else, except where the law requires it.
        </p>
      </Section>

      <Section id="choices" title="Keeping and deleting">
        <ul>
          <li>You can remove your OpenAI key in AI settings at any time. It is deleted straight away.</li>
          <li>Everything else is kept while your account exists.</li>
          <li>
            There is no delete button for rooms or accounts yet. To get a copy of your data or have it deleted, open an issue at{" "}
            <a href={ISSUES} target="_blank" rel="noreferrer">github.com/satyam45-dev/drawlet/issues</a> titled &ldquo;Data request&rdquo;. Issues are public, so leave out your email address; you will be asked for it privately. It is handled within 30 days.
          </li>
          <li>You can also remove Drawlet&rsquo;s access in your <a href="https://myaccount.google.com/permissions" target="_blank" rel="noreferrer">Google account</a>.</li>
        </ul>
      </Section>

      <Section id="security" title="Security">
        <p>
          Traffic uses HTTPS, passwords are hashed, and OpenAI keys are encrypted. No system is perfectly secure, so please don&rsquo;t put passwords or other secrets on a board.
        </p>
      </Section>

      <Section id="children" title="Children">
        <p>Drawlet is not meant for anyone under 16. If a child has made an account, ask for it to be deleted as described above.</p>
      </Section>

      <Section id="changes" title="Changes and contact">
        <p>
          If this policy changes, the date at the top changes too, and the full history is in the <a href={REPO} target="_blank" rel="noreferrer">public repository</a>. Questions go to the <a href={ISSUES} target="_blank" rel="noreferrer">issue tracker</a>.
        </p>
      </Section>
    </DocPage>
  );
}
