import Shell from "@/components/Shell";
import { SITE, OWNER } from "@/lib/site";

export default function Page() {
  return (
    <Shell>
      <h1>About and limits</h1>
      <p>{SITE.name} shows, in one place, what technology vendors are reporting about their own services.{SITE.org ? ` It is provided by ${SITE.org}.` : ""} It is free to use and needs no account.</p>
      <h2>Where the data comes from</h2>
      <p>Every status and incident on this board is copied from the vendor&apos;s own official status page or feed, and every incident links back to it. This board does not test vendor services itself, does not use crowd reports, and does not add its own judgment about severity or cause.</p>
      <h2>Exploited vulnerabilities</h2>
      <p>The Exploited Vulnerabilities page is a daily copy of the CISA Known Exploited Vulnerabilities catalog. It is listed for awareness. This board never labels a vendor outage as a cyberattack.</p>
      <h2>How fresh it is</h2>
      <p>A collector checks each vendor source every 5 to 15 minutes, whether or not anyone has this board open. Each page reloads its data every 60 seconds. The Sources page shows when every source last succeeded.</p>
      <h2>What it cannot tell you</h2>
      <p>A vendor can be having problems before it updates its status page, so an Operational label means the vendor reports no problems, not that the service is confirmed working. Some vendors publish only an incident feed with no severity or state, and for those the stage is read from the vendor&apos;s wording. Some vendors publish no public status source at all, and they are listed as No public source. They are never counted as operational.</p>
      <h2>Not yet included</h2>
      <p>This first release has no email or chat alerts, no regional filter, and no history reports beyond the 24 hour trend. Estimated resolution times are shown only when a vendor publishes one, which this release does not yet read.</p>
      <h2>Appearance</h2>
      <p>The board follows your computer&apos;s light or dark setting. The switch in the top bar overrides it for this browser. The wall display is always dark.</p>
      <h2>Your stack</h2>
      <p>My Technology Stack is saved only in your browser. It is not sent to {OWNER} and it does not follow you to another device. Once you have a stack saved, the board opens on it the first time you visit in a browser session.</p>
      <h2>No warranty</h2>
      <p>This board is provided as is, for information only{SITE.termsUrl ? <>, under the <a href={SITE.termsUrl}>terms of use</a></> : ""}.{SITE.privacyUrl ? <> The <a href={SITE.privacyUrl}>privacy notice</a> explains what is and is not collected.</> : ""} Confirm with the vendor before acting on anything shown here. Vendor names belong to their owners, and listing a vendor does not imply any relationship with {OWNER}.</p>
    </Shell>
  );
}
