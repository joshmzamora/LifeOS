import { describe, expect, it } from "vitest";
import { CACHE, chunk, Phone } from "./service-worker-simulation";

/** A phone with release A installed, closed again. */
async function phoneWith(build = "A", seed = 1, worker: "now" | "before" = "now") {
  const phone = new Phone(seed);
  phone.deploy(build, { worker });
  phone.open();
  await phone.settle();
  phone.quit();
  return phone;
}
async function launch(phone: Phone) {
  const page = phone.open();
  await phone.settle();
  return page;
}
const builds = (phone: Phone) => [...new Set(phone.files.filter((file) => !file.includes("shared")).map((file) => /chunks\/(.+)-\d/.exec(file)![1]))].sort();

describe("saved files across releases", () => {
  it("keeps one permanent cache name, because renaming it deletes files open pages need", () => {
    expect(CACHE).toBe("lifeos-shell-v38");
  });

  it("checks the manifest on reopen without downloading the same page or reading every script", async () => {
    const phone = await phoneWith();
    phone.log.length = 0;
    await launch(phone);
    expect(phone.log.filter(line => line.startsWith("fetch "))).toEqual(["fetch /pod-assets.json"]);
    expect(phone.log.filter(line => line.startsWith("match /_next/"))).toEqual([]);
    expect(phone.log).not.toContain("put /");
    expect(phone.log).not.toContain("put /__pod/release/A");
    expect(await phone.reopensOffline()).toBe(true);
  });

  it("repairs an evicted script even with a matching build and a similarly named URL", async () => {
    const phone = await phoneWith();
    const path = chunk("A-1");
    const store = phone.caches.get(CACHE)!;
    store.set(path + "?old", store.get(path)!);
    store.delete(path);
    phone.log.length = 0;
    await launch(phone);
    expect(phone.log).toContain("fetch " + path);
    expect(store.has(path)).toBe(true);
    expect(await phone.reopensOffline()).toBe(true);
  });

  it("keeps only the current and previous release after five of them", async () => {
    const phone = await phoneWith();
    for (const build of ["B", "C", "D", "E"]) {
      phone.deploy(build);
      await launch(phone);
      phone.quit();
    }
    expect(builds(phone)).toEqual(["D", "E"]);
    expect([...phone.store.keys()].filter((path) => path.includes("/release/"))).toHaveLength(2);
    expect(phone.problems).toEqual([]);
    expect(await phone.reopensOffline()).toBe(true);
  });

  it("keeps the files of a page left open on an old release until it closes", async () => {
    const phone = await phoneWith();
    const old = await launch(phone);
    for (const build of ["B", "C", "D"]) {
      phone.deploy(build);
      phone.close(await launch(phone));
      phone.now += 60 * 60_000;
    }
    phone.close(await launch(phone));
    expect(old.release!.build).toBe("A");
    expect(builds(phone)).toEqual(["A", "C", "D"]);
    expect(await phone.loads(old)).toBe(true);
    phone.quit();
    await launch(phone);
    expect(builds(phone)).toEqual(["C", "D"]);
  });

  it("opens offline after stopping at any single write of an update or cleanup", async () => {
    for (let stop = 1; stop <= 40; stop += 1) {
      const phone = await phoneWith("A", stop);
      for (const build of ["B", "C"]) { phone.deploy(build); await launch(phone); phone.quit(); }
      phone.deploy("D");
      phone.stopAfter = stop;
      await launch(phone);
      expect(phone.problems, `stopped at write ${stop}`).toEqual([]);
      expect(await phone.reopensOffline(), `stopped at write ${stop}`).toBe(true);
      phone.quit();
      phone.stopAfter = Infinity;
      await launch(phone);
      phone.quit();
      await launch(phone);
      expect(phone.savedRelease!.build).toBe("D");
      expect(builds(phone)).toHaveLength(2);
    }
  });

  it("knows the saved app from the home page itself when two updates in a row stop early", async () => {
    const phone = await phoneWith();
    for (const build of ["B", "C"]) {
      phone.deploy(build);
      phone.open();
      while (!phone.record(`release/${build}`)) await phone.settle(1);
      phone.quit();
    }
    expect(phone.savedRelease!.build).toBe("A");
    // Rolling back to A succeeds, so cleanup runs beside the newer records.
    phone.deploy("X");
    phone.releases.pop();
    phone.live = phone.releases[0];
    await launch(phone);
    expect(phone.problems).toEqual([]);
    expect(await phone.reopensOffline()).toBe(true);
    expect(phone.savedRelease!.build).toBe("A");
  });

  it("finishes a download cut on three launches by keeping what arrived", async () => {
    const phone = await phoneWith();
    phone.deploy("B", { own: 12 });
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      phone.stopAfter = 4;
      await launch(phone);
      phone.quit();
      phone.stopAfter = Infinity;
      expect(phone.savedRelease!.build).toBe("A");
      expect(builds(phone)).toEqual(["A", "B"]);
    }
    phone.log.length = 0;
    await launch(phone);
    expect(phone.savedRelease!.build).toBe("B");
    expect(phone.log.filter((line) => line.startsWith("put /_next/")).length).toBeLessThan(8);
  });

  it("keeps the real previous release when the same one is launched again", async () => {
    const phone = await phoneWith();
    phone.deploy("B");
    for (let count = 0; count < 3; count += 1) { await launch(phone); phone.quit(); }
    expect(phone.record("previous").build).toBe("A");
    expect(builds(phone)).toEqual(["A", "B"]);
  });

  it.each(["release/A", "release/B", "release/C"])("deletes nothing while %s is missing and in use", async (lost) => {
    const phone = await phoneWith();
    const old = await launch(phone);
    for (const build of ["B", "C"]) { phone.deploy(build); phone.close(await launch(phone)); }
    phone.now += 60 * 60_000;
    phone.caches.get(CACHE)!.set(chunk("junk-0"), phone.store.get(chunk("A-0"))!);
    phone.log.length = 0;
    // Force a repair, then lose the selected record between saving and cleanup.
    phone.caches.get(CACHE)!.delete("/__pod/release/C");
    phone.open();
    for (let step = 0; step < 200 && !phone.log.includes("put /"); step++) await phone.settle(1);
    expect(phone.log).toContain("put /");
    phone.caches.get(CACHE)!.delete(`/__pod/${lost}`);
    await phone.settle();
    expect(phone.log.filter((line) => line.startsWith("delete"))).toEqual([]);
    expect(await phone.loads(old)).toBe(true);
  });

  it("deletes nothing while a page is open whose release is unknown", async () => {
    const phone = await phoneWith();
    for (const build of ["B", "C"]) { phone.deploy(build); await launch(phone); if (build === "B") phone.quit(); }
    phone.quit();
    const visitor = await launch(phone);
    phone.caches.get(CACHE)!.delete(`/__pod/page/${visitor.id}`);
    phone.stopWorkers();
    phone.now += 60 * 60_000;
    phone.deploy("D");
    phone.log.length = 0;
    await launch(phone);
    expect(phone.savedRelease!.build).toBe("D");
    expect(phone.log.filter((line) => line.startsWith("delete"))).toEqual([]);
  });

  it("counts a page that is still loading as open", async () => {
    const phone = await phoneWith();
    const old = await launch(phone);
    old.loading = true;
    phone.now += 60_000;
    for (const build of ["B", "C"]) { phone.deploy(build); phone.close(await launch(phone)); }
    expect(phone.problems).toEqual([]);
    expect(await phone.loads(old)).toBe(true);
  });

  it("downloads and cleans up one at a time when a new worker installs during cleanup", async () => {
    for (let seed = 1; seed <= 25; seed += 1) {
      const phone = await phoneWith("A", seed);
      for (const build of ["B", "C"]) { phone.deploy(build, { own: 30 }); await launch(phone); phone.quit(); }
      phone.deploy("D");
      phone.log.length = 0;
      phone.open();
      while (!phone.log.some((line) => line.startsWith("delete"))) await phone.settle(1);
      // The next release shares files with one that cleanup is removing.
      phone.releases.push({ build: "E", files: [...phone.releases[1].files, chunk("E-0")], worker: "now" });
      phone.live = phone.releases.at(-1)!;
      phone.freshWorker = true;
      phone.update();
      await phone.settle();
      expect(phone.savedRelease!.build).toBe("E");
      expect(phone.problems, `seed ${seed}`).toEqual([]);
      expect(await phone.reopensOffline()).toBe(true);
    }
  });

  it("upgrades a phone from before records, and cleans up once its old page has closed", async () => {
    const phone = await phoneWith("A", 1, "before");
    for (const build of ["B", "C"]) { phone.deploy(build, { worker: "before" }); await launch(phone); phone.quit(); }
    const old = await launch(phone);
    phone.deploy("D");
    phone.close(await launch(phone));
    phone.close(await launch(phone));
    expect(phone.savedRelease!.build).toBe("D");
    expect(builds(phone)).toEqual(["A", "B", "C", "D"]);
    expect(await phone.loads(old)).toBe(true);
    phone.quit();
    await launch(phone);
    expect(builds(phone)).toEqual(["D"]);
    expect(phone.problems).toEqual([]);
    expect(await phone.reopensOffline()).toBe(true);
  });

  it.each(["now", "before"] as const)("rolls back to an older release (worker: %s) and forward again", async (worker) => {
    const phone = await phoneWith();
    for (const build of ["B", "C", "D"]) { phone.deploy(build); await launch(phone); phone.quit(); }
    phone.live = { ...phone.releases[0], worker };
    phone.freshWorker = true;
    const page = await launch(phone);
    expect(phone.savedRelease!.build).toBe("A");
    expect(await phone.loads(page)).toBe(true);
    expect(await phone.reopensOffline()).toBe(true);
    phone.quit();
    phone.deploy("E");
    for (let count = 0; count < 3; count += 1) { await launch(phone); phone.quit(); }
    expect(phone.savedRelease!.build).toBe("E");
    expect(await phone.reopensOffline()).toBe(true);
    expect(phone.problems).toEqual([]);
    phone.quit();
    phone.deploy("F");
    for (let count = 0; count < 2; count += 1) { await launch(phone); phone.quit(); }
    expect(builds(phone)).toEqual(["E", "F"]);
  });

  it("makes room in full storage by giving up the previous release, never an open page's", async () => {
    const phone = await phoneWith();
    phone.deploy("B");
    await launch(phone);
    phone.quit();
    const open = await launch(phone);
    phone.deploy("C");
    phone.room = [...phone.store].reduce((sum, [path, saved]) => sum + path.length + saved.body.length, 0) + 250;
    phone.close(await launch(phone));
    expect(phone.savedRelease!.build).toBe("C");
    expect(phone.files).not.toContain(chunk("A-0"));
    expect(await phone.loads(open)).toBe(true);
    // Now nothing can be given up, so the working app stays.
    phone.deploy("D", { own: 12 });
    phone.close(await launch(phone));
    expect(phone.savedRelease!.build).toBe("C");
    expect(phone.problems).toEqual([]);
    expect(await phone.reopensOffline()).toBe(true);
  });

  it("opens the home page for a saved /get whose files were removed", async () => {
    const phone = await phoneWith();
    phone.open("/get");
    await phone.settle();
    phone.quit();
    expect(phone.store.has("/get")).toBe(true);
    for (const build of ["B", "C"]) { phone.deploy(build); await launch(phone); phone.quit(); }
    expect(phone.store.has("/get")).toBe(false);
    phone.offline = true;
    const page = phone.open("/get");
    await phone.settle();
    expect(page.release!.build).toBe("C");
    expect(await phone.loads(page)).toBe(true);
  });

  it("answers Reload with the new release saved, then cleans up", async () => {
    const phone = await phoneWith();
    phone.deploy("B");
    await launch(phone);
    phone.quit();
    const page = await launch(phone);
    phone.deploy("C");
    expect(await phone.refresh()).toBe("done");
    expect(phone.savedRelease!.build).toBe("C");
    expect(builds(phone)).toEqual(["B", "C"]);
    expect(await phone.loads(page)).toBe(true);
  });
});

/** Random releases, rollbacks, pages, stops, failed downloads and full storage. */
async function randomRun(seed: number, { oldWorkers }: { oldWorkers: boolean }) {
  const phone = new Phone(seed);
  const pick = (count: number) => Math.floor(phone.random() * count);
  const worker = () => (oldWorkers && phone.random() < 0.4 ? "before" : "now") as "before" | "now";
  const names = Array.from({ length: 5 }, (_, index) => `shared${index}`);
  const some = () => names.filter(() => phone.random() < 0.5);
  phone.deploy("r0", { shared: some(), worker: worker() });
  const steps: string[] = [];
  let saved = false;
  for (let step = 1; step <= 45; step += 1) {
    const roll = phone.random();
    let did = "";
    if (roll < 0.18) { phone.deploy(`r${step}`, { shared: some(), own: 1 + pick(4), worker: worker() }); phone.freshWorker = phone.random() < 0.5; did = `deploy r${step} ${phone.live.worker}`; }
    else if (roll < 0.25) { phone.live = phone.releases[pick(phone.releases.length)]; phone.freshWorker = phone.random() < 0.5; did = `rollback ${phone.live.build} ${phone.live.worker}`; }
    else if (roll < 0.6) { phone.open(phone.random() < 0.1 ? "/get" : "/"); did = "open"; }
    else if (roll < 0.7) { const page = phone.pages[pick(phone.pages.length)]; if (page) phone.close(page); did = "close"; }
    else if (roll < 0.76) { phone.quit(pick(20)); did = "quit"; }
    else if (roll < 0.82) { phone.offline = !phone.offline; did = `offline ${phone.offline}`; }
    else if (roll < 0.87) { phone.flaky = phone.random() < 0.5 ? 0.15 : 0; did = `flaky ${phone.flaky}`; }
    else if (roll < 0.92) { phone.room = phone.random() < 0.6 ? 800 + pick(3000) : Infinity; did = `room ${phone.room}`; }
    else { phone.stopAfter = 1 + pick(12); did = `stop after ${phone.stopAfter}`; }
    steps.push(did);
    // Often leave work unfinished, so actions overlap.
    await phone.settle(phone.random() < 0.5 ? pick(60) : Infinity);
    // Time passes only between loads: a page takes seconds, not hours.
    if (!phone.pages.some(({ loading }) => loading) && phone.random() < 0.5) phone.now += pick(30) * 60_000;
    // Before the first worker has installed, no app can open offline.
    saved ||= Boolean(phone.savedRelease && phone.installed);
    const trace = `seed ${seed}: ${steps.join(", ")}`;
    expect(phone.problems, trace).toEqual([]);
    if (saved && phone.random() < 0.15) expect(await phone.reopensOffline(), trace).toBe(true);
    else for (const page of phone.pages) if (phone.installed && page.saved && phone.random() < 0.1) expect(await phone.loads(page), trace).toBe(true);
  }
  // With a working connection and room, the phone always ends up current and small.
  const trace = `seed ${seed}: ${steps.join(", ")}`;
  Object.assign(phone, { offline: false, flaky: 0, room: Infinity, stopAfter: Infinity });
  phone.quit();
  const last = phone.deploy("last", { shared: some() });
  phone.freshWorker = true;
  await launch(phone);
  for (let count = 0; count < 3; count += 1) { phone.quit(); await launch(phone); }
  expect(phone.savedRelease, trace).toBe(last);
  const previous = phone.releases.find(({ build }) => build === phone.record("previous")?.build);
  expect(new Set(phone.files), trace).toEqual(new Set([...last.files, ...phone.files.filter((file) => previous?.files.includes(file))]));
  expect(phone.problems, trace).toEqual([]);
  expect(await phone.reopensOffline(), trace).toBe(true);
}

describe("any order of releases, pages, stops and failures", () => {
  const runs = Number(process.env.SW_RUNS ?? 150);
  it("always loads the saved app and every open page", async () => {
    for (let seed = 1; seed <= runs; seed += 1) await randomRun(seed, { oldWorkers: false });
  }, 600_000);
  it("also when workers from before records come and go", async () => {
    for (let seed = 1; seed <= runs; seed += 1) await randomRun(100_000 + seed, { oldWorkers: true });
  }, 600_000);
});
