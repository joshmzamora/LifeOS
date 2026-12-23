# Canvas bridge

The bridge reads assignments from the separately installed `canvas-session-mcp` on Windows. It never reads or uploads the Canvas session file itself. It sends only deadline events through the paired LifeOS workspace and runs while the computer is awake.

After the LifeOS version with Canvas pairing is deployed:

1. In LifeOS Settings → Advanced, select **Copy private workspace key**. The key grants workspace access; keep it private.
2. In PowerShell, from this checkout, run `./scripts/install-canvas-bridge.ps1 -DataDirectory <private-local-directory>`. Choose a persistent directory in your own Windows user profile. The installer encrypts the key for your Windows account, copies the bridge there, and creates a task every 15 minutes.
3. Check Windows Task Scheduler → **LifeOS Canvas Sync** for the task result. If the Canvas login expires, run the existing `canvas-session-mcp login` command and the next scheduled run will retry.

To disable the bridge, remove the **LifeOS Canvas Sync** task and delete the chosen private local directory. This does not remove calendar events that were already synced. The bridge handles at most 60 days of past and 120 days of future Canvas planner entries per run; entries with unknown submission status are not imported. Canvas records explicitly marked submitted or graded remove matching bridge events. Missing records and failed fetches do not cause deletions.

Validation: `node --test scripts/canvas-bridge-plan.test.mjs scripts/canvas-bridge.test.mjs`. The `LIFEOS_WORKSPACE` environment variable is only for controlled manual testing; never commit or share it.
