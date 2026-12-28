# Gym product decisions

Reviewed December 27, 2026. The goal is to make Pod useful between sets while keeping the workout list fast and readable. The sources describe their own features and paid tiers. They do not establish that any app improves fitness outcomes.

| Product and source | Useful pattern | Decision for Pod |
| --- | --- | --- |
| [Hevy Pro](https://help.hevyapp.com/hc/en-us/articles/35119778922263-Hevy-Pro-Subscription-How-to-get-Pro-and-What-Does-It-Include) and [performance graphs](https://www.hevyapp.com/features/gym-performance/) | Extended history, sets by muscle, records at specific rep counts | Offer all-time totals and actual best loads by rep count. Put the records inside a lift’s history. |
| [Strong PRO](https://help.strongapp.io/article/132-strong-pro) and [warm-ups](https://help.strongapp.io/article/171-warm-up-calculator) | Plate and warm-up calculators inside the workout | Keep the existing plate calculator. Add a preview of lighter sets with adjustable equipment increments. |
| [Boostcamp Muscle Tracker](https://www.boostcamp.app/features/muscle-tracker) | Compare muscle volume with the previous period and inspect the distribution | Show a map and expandable rows. Pod knows the primary muscle only. Crediting secondary muscles would need an audited exercise catalog. |
| [StrengthLog Premium](https://help.strengthlog.com/help-article/strengthlog-premium/) | Effort logging, workout reports and personal records | Make effort optional under set options. Summarize completed sessions over rolling periods. |
| [Fitbod](https://help.fitbod.me/hc/en-us/articles/360004904714-How-to-Subscribe-to-Fitbod) and [exercise customization](https://help.fitbod.me/hc/en-us/sections/31812780318743) | Personalized suggestions that depend on equipment and usable loads | Keep existing double progression. Skip duplicate or impossible warm-up loads. |
| [Alpha Progression](https://alphaprogression.com/en/fact-sheet) | Suggested weights and reps, alternatives by equipment | Keep Pod’s existing suggestions and session-only swaps. Let people remember equipment increments per lift and unit. |

## How the features work

- In **Swap exercise**, similar movements come first. For a busy lat pulldown station, try **Any gear → Machine** to find other vertical pulls before rows. Equipment is selected manually and resets when you close the picker. You can also filter by equipment when adding exercises.

- In a workout, enter the first working weight and open the exercise menu. Quick previews two steps at 50% and 75%. Standard previews three at 40%, 60% and 80%. These are editable defaults. The minimum and step define available loads. Adding warm-ups leaves working rows untouched. A lift that already has a warm-up or a logged set cannot receive another batch.
- Choose **Remember for this lift** to reuse the minimum and step on this device. The dial goes to the next available load in either direction. Repeat suggestions round down when a lower matching weight exists. The coach checks the actual size of a jump before suggesting more weight. When no lower load fits, review the weight manually.
- Tap a set number to record perceived effort from 1 to 10. Tap a lift’s name to review recent sets and expand personal bests. Each record uses an actual load at exactly that rep count. Ties retain the earliest date.
- Open Progress for 7, 30, 90 days or all time. Session totals include cardio. Strength counts exclude unfinished sets, warm-ups and cardio. Bodyweight work counts toward sets, while only recorded external load contributes to lifted volume. Tap a muscle for exercise totals and the prior period.
- The report reads existing local history only when Progress is open. Rep records are calculated when expanded. No analytics service, additional dependency or storage migration is required.

Avoid adding a social feed, subscription screens or recovery forecasts to the workout list. The best next test on a real phone is whether the keyboard stays out of the way while changing loads, adding warm-ups and checking the first working set.

## Between sets · December 27, 2026

Walking through a routine exposed three breaks in the default list. Completing the final set of a lift could leave the bookmark on that lift, reopening a long list started at the top, and switching to Focus hid the countdown. The comparison below uses published product behavior. It is not a user study.

| Evidence | Decision |
| --- | --- |
| [Hevy live workout details](https://help.hevyapp.com/hc/en-us/articles/35649846517399) and [superset navigation](https://help.hevyapp.com/hc/en-us/articles/35650286563095) | Put the next lift, set number and planned numbers together. Use the existing superset order. Let the lifter choose when to jump so the last set stays available for corrections. |
| [Hevy previous performance](https://help.hevyapp.com/hc/en-us/articles/36011896355479) and [Strong logging](https://help.strongapp.io/article/229-my-first-workout) | Keep the last result beside editable fields. Tapping a different previous result fills one strength row. Completion stays a separate action and the copy can be undone. |
| [Strong timers](https://help.strongapp.io/article/231-rest-timer), [StrongLifts timers](https://support.stronglifts.com/article/39-timer) and [Fitbod workout tools](https://help.fitbod.me/hc/en-us/sections/31812780318743) | Carry the existing automatic countdown into Focus. Read the stored deadline after a mode change or app suspension. Keep it silent and avoid a second timer or settings panel. |
| [Liftin’](https://liftinapp.co/) and [Fitbod editing](https://help.fitbod.me/hc/en-us/articles/360006335593) | Keep automatic progression as the editable starting point. A lifter can choose the last performance on a single row without changing the whole plan. |
| [W3C focus visibility](https://www.w3.org/WAI/WCAG22/Techniques/failures/F110.html) | Reserve layout space for navigation. Keep the list scrollable and hide the shortcut when the keyboard or a short viewport needs the space. |

The next-set shortcut is in the app only. It does not depend on native widgets, network calls or an additional storage key. For a device check, log a set, lock the phone, reopen, switch modes and confirm the remaining time and next row still agree.

## Exercise demonstrations

Pod uses original two-position diagrams, with the moving segment highlighted. Each pair illustrates a movement pattern. The diagrams simplify machine geometry and grip, and are not a real-time form assessment. Exercise-specific cues cover variations such as Smith machine safety stops, the assisted pull-up pad and hammer grip. The guide data is loaded on demand and included in the offline release manifest. No third-party images, tracking scripts or video players are embedded.

- [StrengthLog exercise directory](https://www.strengthlog.com/exercise-directory/) provides technique references and demonstrations. Individual links are stored alongside the movement mapping.
- [Muscle & Strength Smith machine bent-over row](https://www.muscleandstrength.com/exercises/smith-machine-bent-over-row.html) covers the two-arm variation.
- [Mayo Clinic strength training videos](https://www.mayoclinic.org/healthy-lifestyle/fitness/in-depth/strength-training/art-20046031) and [ACE exercise library](https://www.acefitness.org/resources/everyone/exercise-library/) offer additional examples.

When adding a built-in strength exercise, verify the linked equipment and movement, check both poses at phone size, then run the catalog test. Keep custom exercises independent of name-based guesses.
