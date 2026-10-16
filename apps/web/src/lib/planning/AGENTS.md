# Planning and calendar math scope

Follow root `AGENTS.md`. Keep scheduling deterministic and separate from visual components. Date, timezone and DST boundaries are high risk: use the relevant IANA timezone rules, test spring/fall transitions, week start, overnight and due-date boundaries. Availability and recommendations may read commitments but cannot silently mutate them. Shared work sessions are not the same as task intent. Add pure regression tests for any changed math or event placement.
