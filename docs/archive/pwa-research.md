# How far can Pod go as a web app?

> **Archived research, December 24, 2026.** Since then these were built: chore stickers (idea 2), the click (3), Tide in your room (4), tilting water (6), Tide's voice (7) and the Face ID lock (11). One Ocean (1) waits for the two-phone check, see [`../NEXT_STEPS.md`](../NEXT_STEPS.md). Everything else here is an idea, not a plan.

Research for Josh. Checked December 24, 2026. Pod was read from `origin/main` at `6bb97ead`. No code was changed and Pod's live site was not contacted.

## The short answer

1. **Flagship: One Ocean.** Put your phones side by side and Tide swims off the edge of one screen and onto the next. Apart, it is still one shared animal you can all touch at once.
2. The most useful one is **tap tags**: an NFC sticker on the trash can that marks the chore done for everyone.
3. The one that will make Pod feel most like an app every day is **a real click under your finger** on chore checks and logged sets. It is possible on iPhone again, but only in one narrow way.
4. **Update all three phones to iOS 27.3 first.** It came out on December 14. It fixes the overdone blur at the top of installed web apps, runs more animations smoothly, and gives web apps a proper way to handle the keyboard.

### How sure each claim is

- **Works:** Apple or WebKit documents it, or browser data lists it, and nothing found says installed apps are different.
- **Test:** the feature exists, but nobody was found confirming it in an installed app on iOS 27. Exact tests are near the end.
- **No:** WebKit, browser data or a device report says it doesn't work.

I had no iPhone, so nothing here was tried on one. "Browser data" means [MDN's compatibility data](https://github.com/mdn/browser-compat-data), version 8.1.14, downloaded today.

## What Pod already has (not proposed again)

- Instant offline start, launch images for every iPhone, 18 icons, and an opening animation.
- Slide-in screens, swipe back, sheets that follow a finger, and springy lists. The slide-in screens already use view transitions.
- Tide in live 3D (WebGL 2) that follows a finger, plus the postcard you can share.
- Live updates between phones, offline queues, and a screen that stays awake during a workout.
- Vibration on Android. Pod hides the setting on iPhone.

Not in the code today: tilt, sound, home screen badge, protected storage, camera, microphone, passkeys, or several phones acting as one.

## Decisions I kept in mind

| Pod's rule | Why it was made | What I did |
| --- | --- | --- |
| No notifications | Removed in October 2026. The contract says no push alerts, reminders or pressure to check in | Nothing in the top 12 needs them. See "Worth reopening?" |
| No guilt, streaks or invented rewards | From the research behind Tide | Play never earns XP |
| No rest timer | Removed by request | Not proposed |
| Gym details are private | Only an XP summary reaches the suite | Idea 8 would need a new, opt-in exception |
| No Home that says what to do now | You ruled it out | Not proposed |
| Glass only on floating controls | Readability and speed | Kept |
| Nobody logs in | Zero setup, with a known privacy risk. [Issue #665](https://github.com/joshmzamora/LifeOS/issues/665) is still open | Idea 11 is one answer to that open question |

---

## The ranking

Scores are my judgment, from 1 to 5. Effort 5 means the biggest job.

| # | Idea | Wow | Useful daily | iPhone certainty | Effort |
| --- | --- | --- | --- | --- | --- |
| 1 | One Ocean | 5 | 2 | 5 (core), 3 (tilt) | 4 |
| 2 | Tap tags | 4 | 5 | 4 | 2 |
| 3 | A real click | 3 | 5 | 4 | 2 |
| 4 | Tide in your room | 5 | 1 | 3 | 2 to 3 |
| 5 | Cards that become screens | 3 | 5 | 5 | 3 |
| 6 | Water that tilts | 4 | 2 | 3 | 2 |
| 7 | Tide has a voice | 4 | 3 | 4 | 2 |
| 8 | Lift together | 4 | 4 | 5 | 4 |
| 9 | Snap a flyer | 3 | 3 | 4 | 3 |
| 10 | The semester film | 4 | 1 | 4 | 3 |
| 11 | Face ID says who you are | 3 | 3 | 4 | 4 |
| 12 | Tide floating on your computer | 3 | 2 | Computer only | 2 |

---

## The top 12

### 1. One Ocean (flagship)

**What you'd see:** three phones in a row on the kitchen table become one long tank, and Tide swims out of Josh's screen, through Joel's, and leaps on Arav's.

**How it works**
- The suite's server object already holds a live WebSocket to every open phone. Add small "ocean" messages beside the existing snapshots.
- Phones agree on the time by timing a few round trips to the server.
- Phones share a *plan* ("Tide leaves at 8:02:14.300, on this path"), not 60 positions a second. Each phone draws its own window of the same water with the current `tide-ocean.ts` renderer.
- Joining is a tap: "I'm on the left, in the middle, on the right." Later, dragging a finger from one phone onto the next could join them.
- When you're apart, everyone on Tide's screen sees the same Tide and small ripples where others touch.

**Has it been done?** Yes. Google's 2013 Racer ran one track across several phones in ordinary mobile browsers. Its team needed [clock correction every few seconds](https://web.dev/case-studies/racer-sound), because phones drift apart.

**Limits and failure:** if a phone locks or loses its connection, it leaves the ocean and Tide turns around at the new edge. Alone or offline, Tide works exactly as today. Different screen sizes need a small adjustment. Avoid the left screen edge for joining, because Pod uses it for swiping back.

**Privacy and battery:** others can see that you have Tide open. Show that only on Tide's screen, and never store it. Battery use should be about the same as Tide now, plus the radio. Anyone who can already open the suite could join.

**Cost:** Cloudflare bills incoming live messages [at 20 to 1 and outgoing ones not at all](https://developers.cloudflare.com/durable-objects/platform/pricing/). Even three phones sending 10 messages a second each for ten minutes would count as 900 requests, against a free 100,000 a day.

**Size:** large, but it splits well: shared Tide first, side by side second, tilt third.

**Cheap first experiment:** a hidden test page with a plain dot that crosses two phones. If the handoff looks continuous, build it with Tide.

### 2. Tap tags

**What you'd see:** you take the trash out, tap your phone on a sticker on the bin, and everyone's Pod shows it done while Tide gets a fish.

**How it works**
- A web app can't read NFC on iPhone, but Apple's Shortcuts app can. It has a tag automation that can [run immediately](https://macmost.com/using-nfc-tags-and-tap-automations-to-trigger-shortcuts.html), and its [Get Contents of URL](https://support.apple.com/guide/shortcuts/request-your-first-api-apd58d46713f/ios) action can send a request to a server.
- Pod adds one small endpoint: "this person finished this chore". It feeds the same operation as a tap in Chores, so undo, XP and live updates come for free.
- Each person gets a private key that can only finish chores and can be cancelled in Settings.

**Good tags:** trash, vacuum, shower, mop. A tag on the gym bag could open the shortcut that opens Pod, if that test passes.

**Limits and failure:** everyone sets up their own automations once, because Apple [doesn't move them between devices](https://support.apple.com/guide/shortcuts/apdfbdbd7123/). Without signal, the shortcut fails and Pod shows nothing, so the shortcut should say "Not saved". A second tap must do nothing. Don't put a plain web link on the sticker: it would open Safari, not the installed Pod.

**Privacy and battery:** almost no battery. The key sits inside a shortcut, so keep its power tiny.

**Size:** small to medium.

**Cheap first experiment:** no tag needed. Make a shortcut that calls a test address and shows the reply, then run it from the Action button or Siri.

### 3. A real click

**What you'd see:** ticking off a chore or logging a set gives the same small tap in your fingertip that iPhone switches give.

**How it works**
- iPhone web pages have no vibration command. WebKit closed the latest request as [won't fix on November 12, 2026](https://bugs.webkit.org/show_bug.cgi?id=288846).
- iPhone does click when a finger flips a real [switch control](https://bugs.webkit.org/show_bug.cgi?id=271711). Pod can lay an invisible one over the chore check and the "log set" button.
- The old trick, where code pressed a hidden switch, stopped working in iOS 26.5. [Several](https://github.com/flarum/framework/issues/4694) [developers](https://tonyseets.com/colophon/2026-11-05-haptics-out/) report the same. Apple's 26.5 release notes don't mention it. Ignore older articles and libraries that promise more.

**Limits:** one light click only, straight from a finger. No patterns, and nothing when a roommate does something, during a drag, or after loading. [One library](https://haptics.kushagragolash.dev/) lists exactly this limit for 26.5 and later. iOS 27 needs a test.

**Failure:** it stays silent and the button still works. The button must also keep its name and role for VoiceOver.

**Battery:** negligible. **Size:** small for two controls. Don't cover the whole app with hidden switches.

**Cheap first experiment:** one page with three buttons: a visible switch, an invisible switch, and a normal button.

### 4. Tide in your room

**What you'd see:** you point your phone at the living room and a life-size orca is floating over the couch.

**How it works**
- A link marked for AR opens Apple's own AR viewer with a 3D file. Apple showed the current version [at WWDC in June 2026](https://developer.apple.com/videos/play/wwdc2026/215/).
- iOS 27 also added a [`<model>` tag](https://webkit.org/blog/18325/webkit-features-for-safari-27-0/) for 3D in a page. Keep Pod's own renderer for the ocean, since this tag has an opaque background and far less control.
- Tide's file is a GLB. The AR viewer wants USDZ, which Blender can export on Windows.
- Make one file per growth stage, so the orca in your room grows with the suite.

**Limits and failure:** the first version would stand still. Pod bends Tide in its own drawing code, and the file has no skeleton or animation, so swimming in AR means building an animation into the file. It can't react to live data or be shared between phones. If AR isn't available, hide the button.

**Privacy and battery:** Apple's viewer uses the camera; Pod never sees the picture. AR drains the battery quickly, but visits are short.

**Size:** small for a still Tide, medium for a swimming one.

**Cheap first experiment:** open Apple's [sample AR models](https://developer.apple.com/augmented-reality/quick-look/) from a test page saved to the Home Screen. The only report I found of this working in a saved web app is [years old](https://cwervo.com/writing/quicklook-web/).

### 5. Cards that become screens

**What you'd see:** tap a concert poster and that same poster grows into the event page, then shrinks back into its place in the list.

**How it works:** iPhone has supported this since iOS 18, and named styles for it since 18.2. Pod already uses it, but only for the whole screen and the tab bar. Name the tapped poster, its title and the matching parts of the sheet. The Gym card can become the workout the same way.

**Limits and failure:** Pod's sheets already have their own finger-following motion, so a tap would morph and a pull would keep today's behavior. The newer kind that animates only part of a page is [Chrome only](https://developer.mozilla.org/en-US/docs/Web/API/Element/startViewTransition). Reduced motion opens at once.

**Privacy and battery:** none to speak of. **Size:** medium.

**Cheap first experiment:** Events posters only.

### 6. Water that tilts

**What you'd see:** you tip your phone and the ocean's surface stays level, while Tide leans to keep its balance. A shake sends up bubbles.

**How it works:** motion sensors feed two numbers to the existing water shader. A tap on "Tilt the water" asks iPhone for permission.

**Limits and failure:** motion events [pause while a page scrolls](https://bugs.webkit.org/show_bug.cgi?id=329556). Tide's screen never scrolls, so it is a perfect fit. Without permission, the water behaves as today. Pod's layout [can't be locked upright](https://openpwa.net/reference/manifest/orientation/) by a web app, so keep the tilt gentle. Whether iPhone asks again at every launch is unknown.

**Privacy and battery:** the numbers stay on the phone. Stop listening whenever Tide isn't showing. **Size:** small.

**Cheap first experiment:** a test page that shows the tilt numbers from the Home Screen.

### 7. Tide has a voice

**What you'd see (and hear):** Tide clicks when you pet it, a chore lands with a soft splash, and the ocean hums quietly under your own music.

**How it works:** sounds can be made in code, so there is little to download. iPhone's [audio session setting](https://www.w3.org/TR/audio-session/) has an "ambient" type that mixes with other audio and is [described as following the silent switch](https://bgm.cotorano.com/blog/ios-safari-silent-switch-web-audio-game/).

**Bonus: ocean sleep.** Real audio with a title and picture can appear in iPhone's Now Playing controls, and so on the Lock Screen and possibly in the Dynamic Island. Tide's picture could sit there while waves play overnight. This needs the "playback" type, which stops Spotify. It is also shakier: there are open reports of [failing to resume after a pause](https://bugs.webkit.org/show_bug.cgi?id=243258). Never use fake silent audio just to get into the Dynamic Island.

**Limits and failure:** sound needs a first tap, and web audio has [gone silent after returning to an installed app](https://bugs.webkit.org/show_bug.cgi?id=291892). A tester says 26.2 fixed it. Off by default, with one Settings row.

**Privacy and battery:** private. Stop it when Tide leaves the screen. **Size:** small, medium with sleep.

**Cheap first experiment:** one click sound on petting.

### 8. Lift together

**What you'd see:** Josh logs a set and Arav's phone, on the bench beside him, instantly says "Your turn" with Arav's own weight.

**How it works:** a temporary shared room on the same live connection as One Ocean. Each phone keeps its own workout and sends only "I finished a set of bench press".

**Decision to reopen:** the contract keeps exercises, sets and weights private. I'd allow a narrow exception: both people tap Join, only the exercise name and set number are sent, weights stay private, and nothing is stored when it ends.

**Limits and failure:** no rest timer, on purpose. If the gym's signal drops, both workouts carry on alone. The screen already stays awake during a workout, which works in installed apps [since iOS 18.4](https://bugs.webkit.org/show_bug.cgi?id=254545).

**Battery:** a little more than a workout now. **Size:** large.

**Cheap first experiment:** two phones showing each other's set count for one exercise.

### 9. Snap a flyer

**What you'd see:** you photograph a flyer in the Student Union, and a moment later it's an event your roommates can tap I'm in on.

**How it works:** a normal photo picker opens the camera, which avoids the live camera permission that installed apps [ask for again at every launch](https://bugs.webkit.org/show_bug.cgi?id=327237). Shrink the photo on the phone, have [Cloudflare's AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) read the title, date and place, then show them for you to correct before saving.

**Limits and failure:** AI misreads dates, so never save without a look. If it fails, open the same form empty with the photo above it. Pod has "no global create button", so this belongs inside Events. The shared plan record already holds a title and time, so much of the saving exists; it was built for listed events, so home-made ones need checking.

**Privacy:** the photo goes to Cloudflare. Say so, and don't keep it. There is a free daily allowance. **Size:** medium.

**Cheap first experiment:** try ten real campus flyers and count correct dates before building any screen.

### 10. The semester film

**What you'd see:** after finals, a 20-second film of Tide growing up through your fall, with each new thing in its world and who helped, ready for the group chat.

**How it works:** Pod replays the XP record it already has through Tide's renderer, and the phone records the drawing as a video. iPhone supports recording a drawing area and video encoding (since iOS 16.4). The share sheet is the one the postcard uses.

**Limits and failure:** the phone must stay on the screen while it renders. If video fails, make a five-picture postcard. Show totals and good moments, never a ranking of who did least.

**Privacy and battery:** made on the phone, uploaded nowhere by Pod. A short burst of heavy work. **Size:** medium.

**Cheap first experiment:** record three seconds of Tide and send it to yourself in Messages.

### 11. Face ID says who you are

**What you'd see:** a new phone opens Pod, you glance at it, and it knows you're Joel.

**How it works:** passkeys, which Safari on iPhone has supported for years. The Worker checks the sign-in and sets a cookie.

**Decision to reopen:** the no-login choice was deliberate, but issue #665 asks you to decide. A passkey protects a list with a glance and no password.

**Limits and failure:** passkeys are tied to the web address, so **choose a permanent domain first**. Moving later means setting them up again. You need a way back in if someone loses their phone, such as a code from a roommate. The calendar feed and tap tags need their own keys. Offline, Pod should still open what is saved on the phone.

**Privacy:** better than now. Your face never leaves the phone. **Size:** large, because every private address must check it.

**Cheap first experiment:** a separate test page that makes and uses one passkey from the Home Screen.

### 12. Tide floating on your computer

**What you'd see:** while you study, Tide swims in a small window that stays above everything else and leaps when a roommate does a chore.

**How it works:** Chrome and Edge on computers can open a small [always-on-top window](https://openpwa.net/reference/capabilities/document-picture-in-picture/) with real page content. Safari and phones can't.

**Limits and failure:** it closes when Pod closes. Hide the button where it isn't supported.

**Privacy and battery:** a classmate can see your chores, so show only Tide. It does cost laptop battery, so lower the frame rate. **Size:** small.

**Cheap first experiment:** Tide's existing portrait in that window.

---

## More ideas, below the line

- **A Pod card in Apple Wallet.** Tide and this week's chores on a card that [updates by itself](https://developer.apple.com/documentation/walletpasses/adding-a-web-service-to-update-passes). It is real and needs no app, but signing it needs Apple's [$99-a-year membership](https://developer.apple.com/programs/whats-included/). Best buy if you ever pay for one.
- **A Home Screen widget through someone else's app.** [Scriptable](https://apps.apple.com/us/app/-/id1405459188) or [API Widgets](https://apps.apple.com/app/id6756238482) can show data from a web address. Pod could offer a private, read-only one. The look is limited, updates come when iPhone feels like it, and a tap would likely land in Safari.
- **Hold to talk.** "Trash is done, add milk." The keyboard's microphone already does the listening for free. Speech recognition in web pages is currently unreliable, as explained below.
- **Feeding frenzy.** A 30-second three-phone game built on One Ocean. It earns no XP.
- **Tide in WebGPU.** iPhone has had it [since iOS 26](https://developer.apple.com/documentation/safari-release-notes/safari-26-release-notes). It could allow thousands of fish, but rewriting working water buys little you'd notice. Do it only for something WebGL can't do.

---

## Small touches that make it feel native

1. **Protect saved data.** Ask iPhone to keep Pod's storage. WebKit [favors Home Screen apps](https://webkit.org/blog/14403/updates-to-storage-policy/). Nobody sees it, but an offline workout is safer. Pod doesn't ask today. **Do this one now.**
2. **Let iPhone handle the keyboard.** iOS 27.3 added [`interactive-widget`](https://webkit.org/blog/18661/webkit-features-for-safari-27-3/), which shrinks the page above the keyboard. Keep the current code for older versions.
3. **Apple-shaped corners.** Real squircles arrived in 27.3 with [`corner-shape`](https://webkit.org/blog/18661/webkit-features-for-safari-27-3/). Older phones keep round corners.
4. **Titles that shrink as you scroll,** tied exactly to your finger. Works since iOS 26, and runs [more smoothly since 26.4](https://developer.apple.com/documentation/safari-release-notes/safari-26_4-release-notes).
5. **Smoother springs.** In 27.3, bouncy animations can run [apart from the page's own work](https://webkit.org/blog/18661/webkit-features-for-safari-27-3/). You get this free if Pod animates movement and fading rather than size.
6. **Skip the middleman for live data.** Since iOS 27, a web app can tell the phone to [send some requests straight to the network](https://webkit.org/blog/18325/webkit-features-for-safari-27-0/). A tiny speed gain.
7. **A share picture for a new gym record,** using the postcard's code.
8. **Right-click shortcuts on a computer,** such as Gym and Chores on Pod's taskbar icon. iPhone ignores them.
9. **Status bar check on 27.3.** Look at Tide and the light theme again after updating, because the [blur changed](https://bugs.webkit.org/show_bug.cgi?id=324438).

---

## Sounds cool, doesn't work on iPhone

| Idea | Why not |
| --- | --- |
| Live Activity or a custom Dynamic Island | Needs native code. No web version found. Now Playing during real audio is the only way in |
| Floating Tide video over other apps | Works in Safari, but [fails in installed apps](https://bugs.webkit.org/show_bug.cgi?id=303885), last confirmed on iOS 26.6 |
| Buzzing a roommate's phone, or vibration patterns | No vibration command; [won't fix](https://bugs.webkit.org/show_bug.cgi?id=288846) |
| Pod in the share sheet ("Share to Pod") | [Still open since 2019](https://bugs.webkit.org/show_bug.cgi?id=194593) |
| Reading NFC tags inside Pod | [Android only](https://openpwa.net/reference/capabilities/web-nfc/). Use Shortcuts |
| AR built into Tide's own screen (WebXR) | A WebKit engineer: ["WebXR isn't supported on iOS devices"](https://bugs.webkit.org/show_bug.cgi?id=309550) |
| Apple Health, Bluetooth heart straps | No Web Bluetooth, and no web way into Health |
| Syncing while Pod is closed | No background sync, periodic sync or background download in browser data |
| Knowing you've arrived at the gym while closed | Location works only while Pod is open |
| Apple's on-device AI | [Not offered to web pages](https://web-platform-dx.github.io/web-features-explorer/features/languagemodel/); WebKit opposes it. Downloading a model instead risks [running out of memory](https://pinggy.io/blog/run_llm_in_browser_webgpu/) |
| Always-listening voice commands | On iOS 27, recognition often [works once, then goes deaf](https://bugs.webkit.org/show_bug.cgi?id=321436), including in installed apps |
| Links that open the installed Pod | They open Safari. The `webapp://` trick was [reported failing in April 2026](https://community.glideapps.com/t/ios-26-beta-opening-an-installed-web-app-with-an-open-url-action/82464) |
| Hold the icon for quick actions | [Not on iOS](https://openpwa.net/reference/manifest/shortcuts/) |
| Changing the icon after installing | [Never updates](https://bugs.webkit.org/show_bug.cgi?id=325369), still true on 27.2 |
| Picking from contacts | [Behind a developer flag](https://openpwa.net/reference/capabilities/contact-picker/) |
| Locking rotation, or true full screen | No on iPhone |

---

## Every capability, one line each

"Installed iPhone" means Pod opened from the Home Screen.

| Capability | Installed iPhone today | Evidence and notes |
| --- | --- | --- |
| Push and declarative push | **Works,** since 16.4 and 18.4 | [WebKit](https://webkit.org/blog/16535/meet-declarative-web-push/). Must always show a notification. A [crash with "mutable" messages](https://bugs.webkit.org/show_bug.cgi?id=334618) is open |
| Icon badge | **Works,** since 16.4 | Shows only [after notifications are allowed](https://openpwa.net/reference/installation/badging/). Seen on a real iPhone on 18.6.2 |
| View transitions, one page | **Works,** since 18 | Browser data. Pod uses them |
| View transitions between pages | **Works,** since 18.2 | Pod is one page, so no benefit |
| Scroll-driven animation | **Works,** since 26 | [Release notes](https://developer.apple.com/documentation/safari-release-notes/safari-26-release-notes) |
| WebGPU | **Works,** since 26 | [Release notes](https://developer.apple.com/documentation/safari-release-notes/safari-26-release-notes) |
| `<model>` 3D tag | **Works,** since 27 | [WebKit](https://webkit.org/blog/18325/webkit-features-for-safari-27-0/). Safari only |
| AR Quick Look | **Test** | Works in Safari; installed evidence is old |
| WebXR | **No** | WebKit engineer, March 2026 |
| Haptics | **Partly** | One click from a real finger on a switch. Test on 27 |
| Motion and tilt | **Test** | In Safari with permission. Installed behavior and repeat prompts unconfirmed |
| Wake lock | **Works,** since 18.4 | [Bug 254545](https://bugs.webkit.org/show_bug.cgi?id=254545). Pod uses it |
| Share out, with files | **Works** | Pod uses it. Video files need a test |
| Receive shares | **No** | Bug 194593 |
| Shortcuts | **Partly** | Can call Pod's server. Opening the installed app needs a test |
| NFC | **Partly** | Only through Shortcuts |
| Live Activities, widgets | **No** | Native only, or someone else's widget app |
| Wallet passes | **Works,** separately | Needs paid signing. New [poster style in iOS 27](https://developer.apple.com/videos/play/wwdc2026/209/). Anyone can now also [make a simple pass by hand](https://www.idropnews.com/news/ios-27-beta-custom-apple-wallet-passes/265083/) |
| Launch images | **Works** | Pod uses them. The opening is still a web page starting |
| Background sync and fetch | **No** | Android and computers only |
| Storage that lasts | **Works** | [WebKit policy](https://webkit.org/blog/14403/updates-to-storage-policy/). iPhone decides whether to grant it |
| Private file storage (OPFS) | **Works,** since 15.2 | Easier writing since 26. Pod's current storage is enough |
| Passkeys | **Works,** check once installed | Browser data |
| Contacts | **No** | Developer flag |
| Photo picker and camera | **Works** | Use the picker, not a live camera |
| Live camera and microphone | **Partly** | Asks at every launch; [other permission bugs](https://bugs.webkit.org/show_bug.cgi?id=332895) are open |
| Speech to text | **Partly, don't rely on it** | Bug 321436 |
| Text to speech | **Works** | Long supported |
| On-device AI | **No** | Cloudflare's AI is the practical route |
| Now Playing controls | **Works, with bugs** | Background audio in installed apps [fixed in 15.4](https://bugs.webkit.org/show_bug.cgi?id=198277) |
| Picture in picture | **No** | Bug 303885 |
| Bluetooth, Health | **No** | |
| Phones talking live | **Works while open** | WebSockets, as Pod does now. They stop in the background |
| Title bar control, always-on-top window, jump list | **Computer only** | Chrome and Edge |
| One-tap install button | **Computer and Android only** | New in Chrome 158 by browser data. [WebKit opposes it](https://github.com/WebKit/standards-positions/issues/463) |

---

## Would a native wrapper be better?

A thin native app around Pod would unlock Live Activities, widgets, full haptics, the share sheet, Apple Health and NFC reading.

It would cost [$99 a year](https://developer.apple.com/programs/whats-included/), a Mac or a build service, and new builds: TestFlight copies [stop after 90 days](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/). Free signing lasts [7 days and has no push](https://expo.dev/blog/apple-developer-program-explained-free-vs-paid). Widgets and Live Activities still have to be written in Swift. The App Store has a minimum-functionality rule that plain wrappers can fall foul of.

**My take:** not now. Three people get most of the magic without it. Reconsider if you want Health data or gym sets on the Lock Screen.

## Worth reopening?

**Notifications: not yet, and only one kind if ever.** The rule exists to keep Pod quiet, and it is a good one. The one message I could defend is a person speaking to you: "Joel is in for trivia tonight." It would be off by default, never automatic, and never about chores or Tide. The icon badge depends on the same permission, so I wouldn't reopen this just for a badge.

---

## Why One Ocean is the flagship

- **Only Pod can do it.** It needs exactly what you have: three people who live together, live connections, and a pet drawn in real 3D. A calendar or gym app couldn't copy it.
- **It's the most "a website can't do that" idea that a website surely can.** The core uses only drawing, touch and WebSockets, all of which Pod already runs on iPhone.
- **It fits Tide.** Tide belongs to all three of you, and this makes it one animal instead of three copies. It adds no pressure and no XP.
- **It pays for other ideas.** The same live room powers Lift together and the feeding game. Tilt and sound make it better.

Its weakness is honest: it's a delight, not a daily tool. So ship it beside tap tags and the real click, which are.

**The order I'd build in**

1. The phone tests below.
2. Protected storage, the real click, and tap tags.
3. One shared Tide, then side by side.
4. Tilt, sound and AR, whichever passed.

---

## Tests on Josh's iPhone

First note the iOS version (Settings → General → About) on all three phones. Every test must be opened **from the Home Screen icon**, not in Safari. Tests 1 to 3 and 5 to 8 need a small test page; I haven't built one.

1. **Click.** Tap a visible switch, an invisible one, and one laid over a button. Settings → Sounds & Haptics → System Haptics must be on. Try once more in Low Power Mode. *Pass:* you feel a click on all three, each time.
2. **Tilt.** Allow motion, tip the phone, then force-quit and reopen. *Pass:* numbers move. Write down whether it asks again.
3. **AR.** Tap an Apple sample model. *Pass:* the AR viewer opens, and closing it returns to the same screen.
4. **Tag.** Make a tag automation with Run Immediately that calls a test address. Tap with the phone unlocked, then with the screen on but locked. *Pass:* the request arrives without a question. Also check whether Shortcuts' Open App action lists Pod.
5. **Sound.** Play Spotify, then a test sound set to ambient. Flip silent mode. Leave for a minute and return. *Pass:* Spotify keeps playing, silent mode mutes the test sound, and it still works afterwards.
6. **Lock Screen.** Play a one-minute track with a picture, lock the phone, pause for ten seconds, then resume. *Pass:* it resumes. Check the Dynamic Island too.
7. **Film.** Record three seconds of moving drawing and share it to Messages. *Pass:* a roommate can play it.
8. **Passkey.** Create one, force-quit, sign in again. *Pass:* Face ID appears both times.
9. **Two-phone handoff.** Put two phones side by side on campus Wi-Fi, then on cellular. *Pass:* the dot crosses with no visible pause or jump.
10. **After updating to 27.3.** Check the top of Tide and of Events in light mode, and type in a workout. *Pass:* no odd blur, and nothing hides behind the keyboard.

## Where sources disagreed

- **Haptics:** many 2026 articles still teach the old trick. The newer reports about 26.5 win.
- **Speech:** some projects say it began working in installed apps during iOS 26. WebKit's bug tracker shows it breaking again in 27.
- **`webapp://` links:** a 2025 forum post says they work. The same forum says they fail in April 2026.
- **"Apple killed web apps":** outdated. That was a 2024 beta for Europe that was [reversed](https://openpwa.net/reference/platforms/ios-by-version/).
- **iOS 27.4 beta** (December 15) lists [nothing new for web apps](https://developer.apple.com/documentation/safari-release-notes/safari-27_4-release-notes).
