import Link from "next/link";
import { Fact, LegalPage, Part } from "@/components/Legal";
import { FEATURES } from "@/lib/features";
import { MINIMUM_AGE } from "@/lib/legal";

export const metadata = { title: "Terms of use", description: "The agreement between you and Gapr." };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of use" intro="These terms are the agreement between you and Gapr. By creating an account or using Gapr, you accept them.">
      <Part title="Who's who">
        <p>
          &ldquo;Gapr&rdquo;, &ldquo;we&rdquo; and &ldquo;us&rdquo; mean <Fact name="operator" />, who runs the website, phone app and watch app. You can reach us at <Fact name="contactEmail" />.
        </p>
      </Part>

      <Part title="Skiing is on you" id="safety">
        <p>
          <strong>Gapr is not safety equipment.</strong> Skiing and snowboarding can injure or kill you, above all in the backcountry. Maps, trail ratings, slope angles, tours, snow reports, forecasts, avalanche information and other people&apos;s positions can be wrong, late or missing.
        </p>
        <ul>
          <li>Read the full avalanche forecast from the official center before you go. Don&apos;t choose terrain from Gapr alone.</li>
          <li>Follow signs, closures and ski patrol, whatever the app shows.</li>
          <li>Don&apos;t rely on Crew Radar to find someone in an emergency. Call ski patrol or emergency services.</li>
          <li>Don&apos;t use your phone while moving, and don&apos;t ski faster than is safe to improve a stat.</li>
        </ul>
      </Part>

      <Part title="Your account">
        <p>
          You must be at least {MINIMUM_AGE}, and old enough to agree to these terms where you live or have a parent&apos;s permission. Keep your email account secure, because it&apos;s how you sign in. Use one account, as yourself.
        </p>
      </Part>

      <Part title="What you post">
        <p>
          Your ski days, photos and words stay yours. You let us store, process and show them so that Gapr can work, to the people your settings allow. That permission ends when you delete the content or your account, apart from backups that expire on their own.
        </p>
        <p>
          Only post what you have the right to post, and follow the <Link href="/guidelines">community rules</Link>. We have no tolerance for abusive people or objectionable content. We can remove content, take days off leaderboards, and suspend or close accounts that break the rules.
        </p>
      </Part>

      <Part title="Fair use">
        <p>Don&apos;t fake recordings, break into accounts, scrape the site, overload it, or get around its limits. You can use the export in Settings to take out your own data at any time.</p>
      </Part>

      {FEATURES.passes && <Part title="Paid passes">
        <p>
          The free plan needs no payment. Passes are paid once and don&apos;t renew by themselves. The price and what&apos;s included are shown before you pay, and Stripe processes the payment. <Fact name="refunds" />
        </p>
      </Part>}

      <Part title="Leaving">
        <p>
          You can delete your account at any time in <Link href="/settings?section=account">Settings</Link> or the phone app. We may change or stop parts of Gapr. If we ever shut it down, we&apos;ll try to give you time to export your data.
        </p>
      </Part>

      <Part title="No warranty, limited liability">
        <p>
          Gapr is provided as it is, without promises that it will be accurate, uninterrupted or fit for a particular purpose. As far as the law allows, we aren&apos;t liable for injury, loss or damage that comes from relying on Gapr, or for indirect losses. If we are liable, it is for no more than what you paid us in the 12 months before. Nothing here limits rights or liability that the law says can&apos;t be limited.
        </p>
      </Part>

      <Part title="If you got the app from Apple">
        <p>
          These terms are between you and us, not Apple. You may use the app on Apple devices you own or control, as Apple&apos;s App Store rules allow. Apple has no duty to support the app. If it fails to meet a warranty that applies, you can ask Apple to refund what you paid for the app, and Apple owes nothing further. We, not Apple, handle claims about the app, including product liability, legal compliance and intellectual property. You confirm that you aren&apos;t in a country under a US embargo or on a US restricted list. Apple and its subsidiaries can enforce these terms against you as a third-party beneficiary.
        </p>
      </Part>

      <Part title="The law that applies">
        <p>
          The law of <Fact name="jurisdiction" /> applies, along with any consumer protection you have where you live.
        </p>
      </Part>

      <Part title="Changes">
        <p>If we change these terms in a way that matters, we&apos;ll say so on the site or by email before it takes effect. If you keep using Gapr after that, you accept the new terms.</p>
      </Part>

      <p className="text-sm">
        How we handle your data is in the{" "}
        <Link href="/privacy" className="text-accent underline">
          privacy policy
        </Link>
        .
      </p>
    </LegalPage>
  );
}
