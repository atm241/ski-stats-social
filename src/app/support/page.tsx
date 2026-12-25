import Link from "next/link";
import { GetTheApp } from "@/components/GetTheApp";
import { Fact, LegalPage, Part } from "@/components/Legal";

export const metadata = { title: "Support", description: "Get help with Gapr." };

export default function SupportPage() {
  return (
    <LegalPage title="Support" dated={false} intro="Stuck, found a bug, or worried about something on Gapr?">
      <Part title="Contact us">
        <p>
          Write to <Fact name="contactEmail" />. If it&apos;s about a ski day, include its link.
        </p>
      </Part>

      <GetTheApp />

      <Part title="Common questions">
        <ul>
          <li>
            <strong>The sign-in email didn&apos;t come.</strong> Check your spam folder. Links expire after 15 minutes, so <Link href="/login">ask for a new one</Link> if it&apos;s older.
          </li>
          <li>
            <strong>Adding a ski day.</strong> <Link href="/upload">Upload a file</Link> from another app or watch, or record with the phone app.
          </li>
          <li>
            <strong>Who can see my days?</strong> Change it on each day&apos;s page, or for all of them in <Link href="/settings?section=privacy">Settings, under Privacy</Link>.
          </li>
          <li>
            <strong>Someone is bothering me.</strong> Block them from their profile, and <Link href="/guidelines#report">report</Link> what they posted.
          </li>
          <li>
            <strong>Unblocking someone.</strong> Go to <Link href="/settings?section=privacy">Settings, under Privacy</Link>.
          </li>
          <li>
            <strong>Taking my data out or deleting my account.</strong> Both are in <Link href="/settings?section=account">Settings, under Plan and data</Link>.
          </li>
        </ul>
      </Part>
    </LegalPage>
  );
}
