// Identifies the running deployment so open pages, such as a wall display left on for days, can reload themselves after an update.
export const dynamic = "force-dynamic";
export function GET() {
  const v = process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || "local";
  return Response.json({ v }, { headers: { "cache-control": "no-store" } });
}
