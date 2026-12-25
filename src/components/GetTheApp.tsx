import { Smartphone } from "lucide-react";
import { APP_NAME } from "@/lib/brand";
import { iphoneAppUrl } from "@/lib/iphoneApp";

/** Where to get the iPhone app. Nothing until IPHONE_APP_URL is set. */
export function GetTheApp() {
  const url = iphoneAppUrl();
  if (!url) return null;
  return (
    <div className="card flex flex-wrap items-center justify-between gap-3 p-4 text-left text-sm">
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <Smartphone size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden />
        <span className="text-ink-soft">
          <span className="block font-medium text-ink">On an iPhone?</span>
          Record your days with the {APP_NAME} app. Sign in with the same email.
        </span>
      </div>
      <a href={url} className="btn-ghost shrink-0">
        Get the app
      </a>
    </div>
  );
}
