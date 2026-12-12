import Link from "next/link";
import { getBoard } from "@/lib/data";
import { SITE } from "@/lib/site";
import { AutoRefresh, SyncBadge, SyncNotice, Tabs, ThemeSwitch } from "@/components/Ui";

export default async function Shell({ children }: { children: React.ReactNode }) {
  const b = await getBoard();
  const impact = b.incidents.filter((i) => ["major_outage", "partial_outage", "degraded"].includes(i.severity)).length;
  return (
    <>
      <header className="top">
        <Link href="/" className="brand">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2.2" aria-hidden><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z" /></svg>
          {SITE.name}
        </Link>
        <Tabs counts={{ incidents: impact, failing: b.stats.failingSources }} />
        <SyncBadge lastSync={b.lastSync} />
        <ThemeSwitch />
      </header>
      <main className="main">
        <SyncNotice lastSync={b.lastSync} />
        {children}
      </main>
      <footer className="foot">
        {SITE.org && <span>Provided by {SITE.org}</span>}
        <span>Sources are checked every 5 to 15 minutes</span>
        <AutoRefresh seconds={60} />
        <Link href="/tv">Wall display</Link>
        <Link href="/about">About and limits</Link>
        {SITE.termsUrl && <a href={SITE.termsUrl}>Terms</a>}
        {SITE.privacyUrl && <a href={SITE.privacyUrl}>Privacy</a>}
        <a href="https://github.com/getkab/outage-intelligence">Open source by The KAB Group</a>
      </footer>
    </>
  );
}
