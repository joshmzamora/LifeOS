import { Database, Laptop, ShieldCheck } from "lucide-react";

export function SettingsView() {
  return (
    <div className="view settings-view">
      <header className="view-header">
        <div>
          <p className="eyebrow">Preferences</p>
          <h1>Settings</h1>
        </div>
      </header>

      <section className="settings-section" aria-labelledby="calendar-settings">
        <h2 id="calendar-settings">Calendar</h2>
        <dl className="settings-list">
          <div>
            <dt>Week starts</dt>
            <dd>Monday</dd>
          </div>
          <div>
            <dt>Planning day</dt>
            <dd>7:00 AM to 10:00 PM</dd>
          </div>
          <div>
            <dt>Time format</dt>
            <dd>12 hour</dd>
          </div>
        </dl>
      </section>

      <section className="settings-section" aria-labelledby="data-settings">
        <h2 id="data-settings">Data and architecture</h2>
        <div className="architecture-notes">
          <div>
            <Database aria-hidden="true" size={20} />
            <span><strong>LifeOS owns the data</strong><small>Stored in one SQLite Durable Object, with IndexedDB as an offline backup.</small></span>
          </div>
          <div>
            <ShieldCheck aria-hidden="true" size={20} />
            <span><strong>Review before import</strong><small>Future imports propose changes before anything is saved.</small></span>
          </div>
          <div>
            <Laptop aria-hidden="true" size={20} />
            <span><strong>AI stays replaceable</strong><small>No model is required to open or manage your schedule.</small></span>
          </div>
        </div>
      </section>
    </div>
  );
}
