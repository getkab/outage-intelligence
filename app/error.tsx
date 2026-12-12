"use client";
export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div style={{ padding: 40, maxWidth: 640 }}>
      <h1>The board could not load its data</h1>
      <p>The connection to the data store failed, so nothing can be shown right now. No status on this screen should be trusted until it reloads. This is a problem with this board, not a sign that any vendor is down.</p>
      <button className="btn" onClick={() => reset()}>Try again</button>
    </div>
  );
}
