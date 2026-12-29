import Link from "next/link";
import { Fact, LegalPage, Part } from "@/components/Legal";
import { MINIMUM_AGE } from "@/lib/legal";

export const metadata = { title: "Privacy policy", description: "What Gapr stores about you, who sees it, and how to delete it." };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" intro="Gapr logs where and how you ski, which is personal. This page says what we store, who can see it, and how to take it with you or delete it.">
      <Part title="Who we are">
        <p>
          Gapr (the website, phone app and watch app) is run by <Fact name="operator" />. For anything about your data, write to <Fact name="contactEmail" />.
        </p>
      </Part>

      <Part title="What we store">
        <ul>
          <li>
            <strong>Your account:</strong> email address, username, display name, profile photo if you add one, and your settings. There&apos;s no password. We keep sign-in tokens in scrambled (hashed) form.
          </li>
          <li>
            <strong>Your ski days:</strong> the GPS recording you make or import, with its times, heights and speeds, and the stats we work out from it, such as runs, lifts and vertical.
          </li>
          <li>
            <strong>What you add:</strong> captions, photos, comments, likes, favorite mountains, trips, gear, map notes, snow reports, rope drops you report, runs you watch, lines, tours, challenges, trip plans, and the days you say you&apos;re going skiing.
          </li>
          <li>
            <strong>People:</strong> who you follow, who follows you, who you&apos;ve blocked, and which friends you skied with.
          </li>
          <li>
            <strong>Notifications:</strong> what your friends did that we told you about, for about 90 days. If you turn on notifications in the iPhone app, we also keep the address Apple gives us for that phone until you sign out.
          </li>
          <li>
            <strong>Live location:</strong> only if you join a Crew Radar session. We store your latest position in that session, not a trail of where you&apos;ve been.
          </li>
          <li>
            <strong>Reports:</strong> if you report something, or someone reports you, we keep the report and a copy of the reported text.
          </li>
          <li>
            <strong>Payments:</strong> if you buy a pass, Stripe handles your card. We store which pass you have and Stripe&apos;s customer number, never your card details. If you ask to hear about a pass or keepsake, we keep the email address you gave.
          </li>
          <li>
            <strong>Internet address:</strong> we count requests by IP address for a short time to stop abuse.
          </li>
        </ul>
        <p>We don&apos;t show ads, use advertising or analytics trackers, or sell your data.</p>
      </Part>

      <Part title="Apple Health" id="health">
        <p>
          If you turn on Apple Health sync, the phone app reads your ski and snowboard workouts and their GPS routes, and sends them to Gapr as ski days. The phone app reads nothing else from Health.
        </p>
        <p>
          The watch app reads your heart rate, active calories and ski distance while you record, and saves the workout and its route to Health. Your heart rate is sent to Gapr as part of the recording.
        </p>
        <p>
          We use this only to show you your ski days. We never use it for advertising, sell it, or give it to data brokers. You can turn sync off in the app, or remove access in the Health app.
        </p>
      </Part>

      <Part title="Who can see it">
        <ul>
          <li>
            <strong>Your profile is public.</strong> Anyone, signed in or not, can see your name, username, photo, gear and season totals. Totals include days you keep private.
          </li>
          <li>
            <strong>You choose who sees each ski day:</strong> everyone, friends, or only you. New accounts start with friends only. Friends are people you follow who follow you back.
          </li>
          <li>
            <strong>Track ends are hidden.</strong> Other people don&apos;t see the first and last 400 metres of your tracks unless you turn that off in <Link href="/settings?section=privacy">Settings</Link>.
          </li>
          <li>
            <strong>Days you say you&apos;re going skiing</strong> are shown to friends only, with the mountain, until the day is over.
          </li>
          <li>
            <strong>Comments</strong> can be read by anyone who can see that day.
          </li>
          <li>
            <strong>Photos</strong> can be seen by anyone who can see that day. We remove the hidden details cameras save in them, such as where a photo was taken, before storing them.
          </li>
          <li>
            <strong>Share links</strong> work for anyone who has the link, until you revoke it.
          </li>
          <li>
            <strong>Crew Radar</strong> shows your live position to anyone who has the session code. Sessions end after 8 hours.
          </li>
          <li>
            <strong>The public leaderboard</strong> lists you only if you join it.
          </li>
          <li>
            <strong>People you block</strong> can&apos;t see you while they&apos;re signed in, and you can&apos;t see them. Anything public can still be seen by someone who isn&apos;t signed in.
          </li>
          <li>
            <strong>We</strong> can look at your content when something is reported, when you ask for help, or to fix a problem.
          </li>
        </ul>
      </Part>

      <Part title="Other companies involved">
        <ul>
          <li>
            <strong>Email:</strong> Google (Gmail) delivers sign-in links and other email from Gapr. If you email in a ski day, Postmark receives it for us.
          </li>
          <li>
            <strong>iPhone notifications:</strong> Apple delivers them, so their text (such as who commented and what they wrote) passes through Apple.
          </li>
          <li>
            <strong>Payments:</strong> Stripe.
          </li>
          <li>
            <strong>Maps:</strong> satellite and topo maps on day pages load from Esri, which sees your IP address and the area you&apos;re viewing.
          </li>
          <li>
            <strong>Shops:</strong> links to gear shops may include a code that earns us a commission. The shop&apos;s own policy applies once you&apos;re there.
          </li>
        </ul>
        <p>Weather and avalanche services get a mountain&apos;s location from our server, not anything about you. We also share data if the law requires it.</p>
      </Part>

      <Part title="On your device">
        <p>
          The website uses one cookie, to keep you signed in for up to 30 days. Your browser also remembers your theme, map settings and any tours you save for offline use. The phone app keeps your sign-in, and recordings that haven&apos;t uploaded yet, on your phone.
        </p>
      </Part>

      <Part title="How long we keep it" id="delete">
        <p>
          We keep your data until you delete it. Deleting your account removes your profile, days, recordings, photos, comments and everything else tied to it straight away. Copies in our backups are gone within about 14 days. Stripe keeps payment records for as long as the law requires.
        </p>
        <p>
          Delete your account in <Link href="/settings?section=account">Settings</Link>, under Your data, or on the You tab in the phone app.
        </p>
      </Part>

      <Part title="Your choices">
        <p>
          You can download everything as a ZIP, change your details, and delete single days or your whole account in <Link href="/settings">Settings</Link>. Depending on where you live, you may have more rights, such as objecting to how we use your data or complaining to your data protection authority. Write to <Fact name="contactEmail" /> and we&apos;ll help.
        </p>
        <p>We use your data to run the service you signed up for, to keep it safe and fair, and, for Apple Health, location and photos, because you gave permission.</p>
      </Part>

      <Part title="Age">
        <p>Gapr isn&apos;t for children under {MINIMUM_AGE}. If you think a younger child has an account, tell us and we&apos;ll delete it.</p>
      </Part>

      <Part title="Changes">
        <p>If we change this policy in a way that matters, we&apos;ll say so on the site or by email before it takes effect.</p>
      </Part>
    </LegalPage>
  );
}
