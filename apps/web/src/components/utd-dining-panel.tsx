"use client";

import { ExternalLink, Utensils, X } from "lucide-react";
import { useMemo, useState } from "react";
import {
  preferredDiningMenuPeriodId,
  type UtdDiningLocation,
  type UtdDiningMenuPeriod,
} from "@/lib/integrations/utd/dining";
import styles from "./utd-dining-panel.module.css";

const DINE_ON_CAMPUS_HOURS_URL = "https://dineoncampus.com/utdallasdining/hours-of-operation";
const UTD_AUXILIARY_DINING_URL = "https://services.utdallas.edu/dining/";

interface MenuResponse {
  periods?: UtdDiningMenuPeriod[];
  unavailable?: boolean;
  message?: string;
  error?: string;
}

function sourceLabel(location: UtdDiningLocation): string {
  if (location.sourceIds.includes("dine-on-campus") && location.sourceIds.includes("utd-auxiliary")) return "UTD + Dine On Campus";
  if (location.sourceIds.includes("dine-on-campus")) return "Dine On Campus";
  return "UTD Dining";
}

function usableMenu(location: UtdDiningLocation): boolean {
  return Boolean(location.id && location.sourceIds.includes("dine-on-campus"));
}

export function UtdDiningPanel({
  className,
  enabled,
  loaded,
  unavailable,
  message,
  locations,
}: {
  className: string;
  enabled: boolean;
  loaded: boolean;
  unavailable: boolean;
  message: string | null;
  locations: UtdDiningLocation[];
}) {
  const [selected, setSelected] = useState<UtdDiningLocation | null>(null);
  const [periods, setPeriods] = useState<UtdDiningMenuPeriod[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [menuUnavailable, setMenuUnavailable] = useState(false);
  const [menuMessage, setMenuMessage] = useState<string | null>(null);
  const [activePeriodId, setActivePeriodId] = useState<string | null>(null);

  const activePeriod = useMemo(() => {
    if (periods.length === 0) return null;
    return periods.find((period) => period.id === activePeriodId) ?? periods[0];
  }, [activePeriodId, periods]);

  async function openMenu(location: UtdDiningLocation) {
    setSelected(location);
    setPeriods([]);
    setActivePeriodId(null);
    setMenuMessage(null);
    setMenuUnavailable(false);

    if (!location.id) {
      setMenuUnavailable(true);
      setMenuMessage("A live in-app menu is not published for this location.");
      return;
    }

    setMenuLoading(true);
    try {
      const params = new URLSearchParams({ locationId: location.id });
      const response = await fetch(`/api/integrations/utd/dining/menu?${params}`, { cache: "no-store" });
      const body = await response.json() as MenuResponse;
      if (!response.ok) throw new Error(body.error || "Menu unavailable.");
      const nextPeriods = body.periods ?? [];
      setPeriods(nextPeriods);
      setActivePeriodId(preferredDiningMenuPeriodId(nextPeriods));
      setMenuUnavailable(body.unavailable === true || nextPeriods.length === 0);
      setMenuMessage(body.message ?? (nextPeriods.length === 0 ? "No menu items are published for this location right now." : null));
    } catch {
      setMenuUnavailable(true);
      setMenuMessage("The live menu could not be loaded right now.");
    } finally {
      setMenuLoading(false);
    }
  }

  function closeMenu() {
    setSelected(null);
    setPeriods([]);
    setActivePeriodId(null);
    setMenuLoading(false);
    setMenuUnavailable(false);
    setMenuMessage(null);
  }

  return (
    <section className={className}>
      <div className={styles.header}>
        <div>
          <span className={styles.kicker}>Right now</span>
          <h2><Utensils aria-hidden="true" size={16} /> Dining</h2>
          <small>Live status + menus</small>
        </div>
        <div className={styles.headerActions}>
          <a href={DINE_ON_CAMPUS_HOURS_URL} target="_blank" rel="noreferrer">Hours</a>
          <a href={UTD_AUXILIARY_DINING_URL} target="_blank" rel="noreferrer" aria-label="Open UT Dallas Dining Services">
            <ExternalLink aria-hidden="true" size={14} />
          </a>
        </div>
      </div>

      {!enabled ? (
        <p className={styles.empty}>Dining is off in your campus sources.</p>
      ) : unavailable && loaded ? (
        <div className={styles.notice} role="status">
          <strong>Dining sources temporarily unavailable</strong>
          <p>{message ?? "UT Dallas and Dine On Campus are not returning live dining data right now."}</p>
          <div className={styles.noticeActions}>
            <a href={DINE_ON_CAMPUS_HOURS_URL} target="_blank" rel="noreferrer">Dine On Campus</a>
            <a href={UTD_AUXILIARY_DINING_URL} target="_blank" rel="noreferrer">UTD Dining</a>
          </div>
        </div>
      ) : loaded && locations.length === 0 ? (
        <div className={styles.notice} role="status">
          <strong>Nothing is reporting open right now</strong>
          <p>{message ?? "Check the full schedule for the next opening time."}</p>
          <a className={styles.scheduleLink} href={DINE_ON_CAMPUS_HOURS_URL} target="_blank" rel="noreferrer">View full hours</a>
        </div>
      ) : (
        <div className={styles.locationList}>
          {locations.slice(0, 8).map((location) => (
            <div className={styles.locationRow} key={`${location.id ?? location.area}:${location.venue}:${location.hours}`}>
              <div className={styles.locationCopy}>
                <div className={styles.locationTitle}>
                  <strong>{location.venue}</strong>
                  {location.closingSoon && <span>Closing soon</span>}
                </div>
                <small>
                  {location.area}
                  {location.boost ? " · Boost" : ""}
                  {location.deliveryRobot ? " · Robot" : ""}
                </small>
                <em>{sourceLabel(location)}</em>
              </div>
              <div className={styles.locationSide}>
                <span data-closing={location.closingSoon}>{location.hours}</span>
                {usableMenu(location) ? (
                  <button type="button" onClick={() => void openMenu(location)}>Menu</button>
                ) : location.menuUrl ? (
                  <a href={location.menuUrl} target="_blank" rel="noreferrer">Menu</a>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {selected && (
        <div className={styles.menuBrowser}>
          <div className={styles.menuHeader}>
            <div>
              <span>Today&apos;s menu</span>
              <strong>{selected.venue}</strong>
            </div>
            <button type="button" onClick={closeMenu} aria-label="Close dining menu"><X aria-hidden="true" size={15} /></button>
          </div>

          {menuLoading ? (
            <div className={styles.menuLoading} role="status"><span /><span /><span /><em>Loading menu</em></div>
          ) : menuUnavailable ? (
            <div className={styles.menuEmpty} role="status">
              <p>{menuMessage ?? "No menu is published right now."}</p>
              {selected.menuUrl && (
                <a href={selected.menuUrl} target="_blank" rel="noreferrer">Open full menu <ExternalLink aria-hidden="true" size={11} /></a>
              )}
            </div>
          ) : activePeriod ? (
            <>
              {periods.length > 1 && (
                <div className={styles.periodTabs} role="tablist" aria-label="Dining menu period">
                  {periods.map((period) => (
                    <button
                      type="button"
                      role="tab"
                      key={period.id}
                      aria-selected={period.id === activePeriod.id}
                      data-active={period.id === activePeriod.id}
                      onClick={() => setActivePeriodId(period.id)}
                    >
                      {period.name}
                    </button>
                  ))}
                </div>
              )}

              <div className={styles.menuCategories}>
                {activePeriod.categories.slice(0, 4).map((category) => (
                  <section key={category.id}>
                    <h3>{category.name}</h3>
                    <div>
                      {category.items.slice(0, 5).map((item) => (
                        <article key={item.id}>
                          <div>
                            <strong>{item.name}</strong>
                            {item.description && <p>{item.description}</p>}
                            {item.labels.length > 0 && <small>{item.labels.slice(0, 3).join(" · ")}</small>}
                          </div>
                          {item.calories && <span>{item.calories} cal</span>}
                        </article>
                      ))}
                    </div>
                  </section>
                ))}
              </div>

              {selected.menuUrl && (
                <a className={styles.fullMenuLink} href={selected.menuUrl} target="_blank" rel="noreferrer">
                  Full menu on Dine On Campus <ExternalLink aria-hidden="true" size={11} />
                </a>
              )}
            </>
          ) : null}
        </div>
      )}
    </section>
  );
}
