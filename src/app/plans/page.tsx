import Link from "next/link";
import { PlansBoard } from "@/components/PlansBoard";
import { SectionTabs } from "@/components/SectionTabs";
import { currentUser } from "@/lib/auth";
import { skiPlans } from "@/lib/skiPlans";

export const metadata = { title: "Who's skiing" };

export default async function PlansPage({ searchParams }: { searchParams: Promise<{ mountain?: string | string[] }> }) {
  const [{ mountain }, me] = await Promise.all([searchParams, currentUser()]);
  const plans = me ? await skiPlans(me) : null;
  return (
    <div className="max-w-2xl space-y-8">
      <h1 className="text-3xl font-bold tracking-tight">Crew</h1>
      <SectionTabs section="crew" current="/plans" />
      {plans ? (
        <PlansBoard initial={plans} mountain={plans.mountains.find((m) => m.slug === mountain)?.slug} />
      ) : (
        <p className="text-sm text-ink-soft">
          <Link href="/login?next=/plans" className="text-accent hover:text-accent-strong">
            Sign in
          </Link>{" "}
          to see where your friends are skiing, and tell them when you&apos;re going.
        </p>
      )}
    </div>
  );
}
