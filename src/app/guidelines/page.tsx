import { Fact, LegalPage, Part } from "@/components/Legal";

export const metadata = { title: "Community rules", description: "How to treat each other on Gapr, and what happens when someone doesn't." };

export default function GuidelinesPage() {
  return (
    <LegalPage title="Community rules" dated={false} intro="Gapr is for skiers and riders of every level. These rules cover everything you post: names, photos, captions, comments, notes and reports.">
      <Part title="Not allowed">
        <ul>
          <li>
            <strong>Harassment or hate:</strong> threats, bullying, slurs, or attacks on people for who they are.
          </li>
          <li>
            <strong>Sexual, violent or shocking content.</strong>
          </li>
          <li>
            <strong>Other people&apos;s privacy:</strong> sharing someone&apos;s address, contact details or whereabouts, or photos they&apos;d object to.
          </li>
          <li>
            <strong>False safety information:</strong> made-up snow, hazard or avalanche reports. Someone may act on them.
          </li>
          <li>
            <strong>Cheating:</strong> faked or edited recordings, car rides logged as runs, or someone else&apos;s days as yours.
          </li>
          <li>
            <strong>Spam, scams and pretending to be someone else.</strong>
          </li>
          <li>
            <strong>Anything illegal,</strong> or encouraging others to duck closures.
          </li>
        </ul>
      </Part>

      <Part title="If you see something" id="report">
        <p>
          Use <strong>Report</strong> next to it. The person isn&apos;t told who reported them. We aim to review every report within 24 hours. You can also write to <Fact name="contactEmail" />.
        </p>
        <p>
          To stop seeing someone, open their profile and choose <strong>Block</strong>. You disappear from each other&apos;s Gapr, and they aren&apos;t told.
        </p>
        <p>If someone is in danger, call emergency services first.</p>
      </Part>

      <Part title="What we do">
        <p>
          Depending on what happened, we remove the content, take days off the leaderboards, or suspend the account. If you think we got it wrong, write to us and we&apos;ll look again.
        </p>
      </Part>
    </LegalPage>
  );
}
