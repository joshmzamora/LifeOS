/** Chores for someone who is only looking around. The list belongs to a suite, and so do its names. */
export function GuestChores() {
  return (
    <>
      <header className="lifeos-page-header"><div><h1 className="lifeos-page-title">Chores</h1><p>Shared by one suite</p></div></header>
      <div className="lifeos-empty">
        <strong>This list belongs to a suite.</strong>
        <span>If you live there, say who you are. If you’re just looking around, the website has a demo.</span>
        <button type="button" className="lifeos-action button-primary" onClick={() => window.dispatchEvent(new Event("lifeos:open-profiles"))}>Choose your name</button>
        {/* A full load: the website is a page of its own, not a screen of the app. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="lifeos-action" href="/get">Open the demo</a>
      </div>
    </>
  );
}
