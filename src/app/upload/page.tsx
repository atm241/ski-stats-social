import { ChevronDown } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { SectionTitle } from "@/components/ui";
import { HealthImport } from "./HealthImport";
import { Uploader } from "./Uploader";

const GUIDES: { app: string; gives: string; steps: string[] }[] = [
  {
    app: "Slopes",
    gives: "your whole season, or one day",
    steps: [
      "Whole season on iPhone: tap the box above, then Browse → iCloud Drive → Slopes → GPSLogs, and select every .slopes file.",
      "One day: in Slopes, Logbook → open the day → ••• → Export As → Slopes (.slopes) or GPX.",
    ],
  },
  { app: "Ski Tracks", gives: ".skiz or .kmz", steps: ["Open a day → Share / Export → .skiz or Google Earth .kmz. A zipped season folder works too."] },
  { app: "Garmin", gives: ".fit or .gpx", steps: ["Garmin Connect on the web → Activities → open the ski activity → settings → Export to GPX or Original (.fit)."] },
  {
    app: "Strava",
    gives: "your archive .zip",
    steps: ["Settings → My Account → Download or Delete Your Account → Request Your Archive. We keep only the ski and snowboard days."],
  },
];

export const metadata = { title: "Upload" };

export default async function UploadPage() {
  await requireUser();
  return (
    <div className="max-w-2xl space-y-10">
      <section>
        <h1 className="text-3xl font-bold tracking-tight">Upload days</h1>
        <p className="mt-1 mb-6 text-sm text-ink-soft">Every day is measured from its GPS track with the same rules, whichever app recorded it.</p>
        <Uploader />
        <p className="mt-3 text-xs text-ink-faint">Files need timestamps and elevation. Car rides are left out, and days with impossible numbers stay off the leaderboard until reviewed.</p>
      </section>

      <section>
        <SectionTitle>Where to find your files</SectionTitle>
        <div className="card divide-y divide-line overflow-hidden">
          {GUIDES.map((g) => (
            <details key={g.app} className="group">
              <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm transition-colors -outline-offset-2! hover:bg-raised [&::-webkit-details-marker]:hidden">
                <span className="font-medium">{g.app}</span>
                <span className="text-ink-soft">{g.gives}</span>
                <ChevronDown size={16} className="ml-auto shrink-0 text-ink-faint transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <div className="space-y-2 px-4 pb-4 text-sm leading-relaxed text-ink-soft">
                {g.steps.map((step) => (
                  <p key={step}>{step}</p>
                ))}
              </div>
            </details>
          ))}
        </div>
      </section>

      <HealthImport />
    </div>
  );
}
