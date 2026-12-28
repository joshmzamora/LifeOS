// Side or front views of two checkpoints. Coordinates are on a 100 × 100 grid.
// The highlighted path shows the moving segment, not the path of the weight.
export type Pose = [headX: number, headY: number, body: string, moving: string, support?: string, load?: [number, number]];
type Guide = [start: Pose, finish: Pose, setup: string, action: string];
const front = "M50 26V55L38 90H31M50 55L62 90H69";
const standing = "M45 26V56L48 73L45 92H55";
const seated = "M38 27V58H66L70 89H80";
const seat = "M30 25V65H59M44 65V94";
const bench = "M10 67H66M17 67V92M61 67V92";
const rails = bench + "M38 12V92M33 92H43";
const lying = "M30 59H59L75 64L79 91H89";
const squatTop: Pose = [54, 14, "M53 25V54M53 27L65 38L63 26", "M53 54L55 73L53 92H64"];
const hang = "M26 7H74";
const up: Pose = [50, 29, "M50 39V62L43 93M50 62L57 93", "M39 39H61M39 39L33 8M61 39L67 8", hang];
const openFly: Pose = [50, 15, front, "M50 29L29 29L11 35M50 29L71 29L89 35"];
const closedFly: Pose = [50, 15, front, "M50 29L32 35L46 42M50 29L68 35L54 42"];
const hinged = "M62 35L31 52L45 71L39 92H50";
const raisedHips = "M30 58L58 58L80 58L81 91H91";
const legs = "M37 26V58H65M37 30L45 51";
const legUp: Pose = [37, 15, legs, "M65 58L92 58V50", seat];
const legDown: Pose = [37, 15, legs, "M65 58L62 87H71", seat];
const trunk = "M44 40L37 67L41 91H50";
const movements: Record<string, Guide> = {
  smithBench: [[18,59,lying,"M30 59L38 72L38 51",rails,[38,51]],[18,59,lying,"M30 59L38 24",rails,[38,24]],"Plant your feet. Position the bench so the bar lowers over your chest.","Press along the rails with wrists over elbows. Lower the bar slowly."],
  bench: [[18,59,lying,"M30 59L43 70L43 50",bench,[43,50]],[18,59,lying,"M30 59L32 25",bench,[32,25]],"Plant both feet. Set your shoulders against the bench and center the load over your chest.","Press up with wrists over elbows. Lower toward your chest under control."],
  incline: [[18,32,"M27 41L49 63L74 63L81 91H90","M27 41L40 54L40 34","M9 34L45 70H70M46 70V95",[40,34]],[18,32,"M27 41L49 63H74L81 91H90","M27 41L30 9","M9 34L45 70H70M46 70V95",[30,9]],"Rest your back on the angled pad with feet planted and weights beside your upper chest.","Press upward over your shoulders. Lower slowly to the starting position."],
  chest: [[38,16,seated,"M38 32L25 43L45 38",seat],[38,16,seated,"M38 32L75 32",seat],"Adjust the seat until the handles line up with your chest. Keep your back on the pad.","Push the handles forward, then bring them back without letting the stack slam."],
  fly: [openFly,closedFly,"Keep a soft bend in your elbows with your arms open at chest height.","Sweep your arms together in a wide arc. Open slowly without forcing a stretch."],
  reverseFly: [closedFly,openFly,"Start with arms in front of your chest and elbows slightly bent.","Spread your arms out to the sides without shrugging, then ease them back together."],
  shoulder: [[50,35,"M50 45V69L32 74V94M50 69L68 74V94","M50 45H28V26M50 45H72V26","M25 77H75"],[50,35,"M50 45V69L32 74V94M50 69L68 74V94","M50 45L39 9M50 45L61 9","M25 77H75"],"Sit tall with the load at shoulder height. Stack wrists above elbows.","Press overhead without arching your lower back. Lower under control."],
  overhead: [[44,29,trunk,"M44 42L57 55L57 36",undefined,[57,36]],[44,29,trunk,"M44 42L49 8",undefined,[49,8]],"Stand with the bar at your upper chest and forearms nearly vertical.","Move your chin out of the way. Press the bar up over your shoulders, then lower it."],
  side: [[50,15,front,"M50 29L38 43L32 61M50 29L62 43L68 61"],openFly,"Keep your shoulders relaxed, arms by your sides and elbows slightly bent.","Lead with your elbows to about shoulder height. Lower without swinging."],
  shrug: [[50,15,front,"M31 62V31L50 27L69 31V62"],[50,15,front,"M31 53V22L50 27L69 22V53"],"Stand tall with straight arms and a neutral neck.","Lift your shoulders toward your ears, pause and lower. Keep the motion vertical."],
  curl: [[45,15,standing,"M45 28V46L52 64",undefined,[52,64]],[45,15,standing,"M45 28V46L60 32",undefined,[60,32]],"Start with your arms almost straight. Keep your upper arms steady.","Bend at the elbows to curl the load toward your shoulders. Lower slowly."],
  machineCurl: [[38,16,seated,"M38 31L55 42L74 52",seat+"M41 40L65 55"],[38,16,seated,"M38 31L55 42L59 21",seat+"M41 40L65 55"],"Align your elbows with the pivot and support your upper arms on the pad.","Curl the handles toward you. Keep your upper arms down on the return."],
  down: [[45,15,standing,"M45 28V46H65","M65 46L76 5"],[45,15,standing,"M45 28V66","M45 66L76 5"],"Face the high pulley with elbows close to your sides.","Straighten your elbows to bring the handle down. Keep your upper arms still as it rises."],
  extension: [[44,29,trunk,"M44 42L35 23L24 39"],[44,29,trunk,"M44 42L35 23L36 5"],"With elbows pointing up, bend them so the load sits behind your head.","Straighten your elbows overhead, keeping your ribs down. Bend slowly to return."],
  row: [[28,23,"M31 34L36 64L62 56L84 72","M31 35L69 41","M20 71H49M69 41L95 48"],[28,23,"M31 34L36 64L62 56L84 72","M31 35L19 52L39 51","M20 71H49M39 51L95 48"],"Sit tall, reach for the handles and keep your torso steady.","Draw your elbows back toward your sides. Reach forward without rocking."],
  bent: [[73,30,hinged,"M62 35L61 72",undefined,[61,72]],[73,30,hinged,"M62 35L42 29L51 47",undefined,[51,47]],"Hinge forward with knees soft and arms hanging beneath the shoulders.","Pull toward the lower ribs. Lower the load while keeping your back angle steady."],
  face: [[45,15,standing,"M45 29L81 23","M81 23L96 20"],[45,15,standing,"M45 29L29 32L44 20","M44 20L96 20"],"Face the pulley with arms extended and the rope near eye height.","Pull the ends toward either side of your face with elbows high. Return slowly."],
  pull: [up,[50,6,"M50 16V40L43 71M50 40L57 71","M50 16L29 26L33 8M50 16L71 26L67 8",hang],"Take a secure grip and start with arms extended and shoulders engaged.","Drive elbows down to lift your chin above the bar. Lower without swinging."],
  pulldown: [[50,35,"M50 45V69L32 74V94M50 69L68 74V94","M39 45H61M39 45L29 12M61 45L71 12","M50 3V12M18 12H82M25 78H75"],[50,35,"M50 45V69L32 74V94M50 69L68 74V94","M39 45H61M39 45L24 61L25 42M61 45L76 61L75 42","M50 3V42M18 42H82M25 78H75"],"Secure your thighs under the pad and reach overhead with your chest lifted.","Pull your elbows down toward your ribs. Keep the bar in front and let your arms extend slowly."],
  squat: [squatTop,[58,30,"M51 40L30 63M51 40L63 52L65 39","M30 63L63 62L53 92H64"],"Set your feet about shoulder-width apart. Brace your trunk before you descend.","Bend hips and knees together, keeping your feet planted. Push the floor away to stand."],
  hinge: [[45,15,standing,"M45 28L53 62",undefined,[53,62]],[68,29,"M58 34L26 51L46 69L42 92H53","M58 34L52 69",undefined,[52,69]],"Stand tall with the weight close to your thighs and knees slightly bent.","Move your hips back and keep the load close to your legs. Stop before your back rounds and stand tall."],
  press: [[19,32,"M26 42L48 72M29 48L30 68","M48 72L38 41L65 46","M13 43L43 81H68M51 30L80 60"],[19,32,"M26 42L48 72M29 48L30 68","M48 72L81 30","M13 43L43 81H68M67 14L94 43"],"Set your feet on the platform with your back and hips against the seat.","Press through your feet without snapping the knees straight. Return only as far as your hips stay down."],
  lunge: [[63,14,"M60 25L55 53M60 28V62","M55 53L69 71L73 92H82M55 53L40 73L21 87L30 92"],[63,30,"M60 41L52 66M60 43V75","M52 66L77 66L73 92H82M52 66L42 88L21 87L30 92"],"Use a staggered stance with enough space between your feet for balance.","Bend both knees, keeping the front foot planted. Drive through the front foot to rise."],
  split: [[63,14,"M60 25L55 53M60 28V62","M55 53L69 71L73 92H82M55 53L39 74L18 61","M5 65H27M14 65V93"],[63,30,"M60 41L52 66M60 43V75","M52 66L77 66L73 92H82M52 66L35 82L18 61","M5 65H27M14 65V93"],"Support the top of your rear foot on a stable bench. Plant your front foot firmly.","Lower your back knee toward the floor, then push through the front leg to rise."],
  extendLeg: [legDown,legUp,"Line up your knees with the pivot and place the pad above your ankles.","Straighten your knees without kicking. Pause, then lower the pad slowly."],
  curlLeg: [legUp,legDown,"Align your knees with the pivot and rest the backs of your ankles on the roller.","Bend your knees to draw the roller down and back. Keep your hips on the seat."],
  prone: [[11,49,"M22 49H59M22 49L18 66","M59 49L88 49","M8 57H64M27 57V90M57 57V90"],[11,49,"M22 49H59M22 49L18 66","M59 49L53 20","M8 57H64M27 57V90M57 57V90"],"Lie face down with knees near the pivot and the roller above your heels.","Curl your heels toward your hips. Keep your pelvis on the pad as you lower."],
  abduct: [[50,15,"M50 26V57M50 30L32 56M50 30L68 56","M50 57L43 67V91M50 57L57 67V91","M28 63H72"],[50,15,"M50 26V57M50 30L32 56M50 30L68 56","M50 57L22 67V91M50 57L78 67V91","M28 63H72"],"Sit with the pads against your outer thighs and hold the handles.","Open your knees against the pads without rocking. Bring the pads back slowly."],
  thrust: [[19,58,"M77 64L81 91H91","M30 58L54 80L77 64","M6 65H34M22 65V93",[54,80]],[19,58,"M81 91H91",raisedHips,"M6 65H34M22 65V93",[58,58]],"Brace your upper back against a stable bench. Center the padded bar over your hips.","Drive through your feet until your hips line up with your shoulders and knees. Lower without arching."],
  bridge: [[12,85,"M22 86H49M68 65L84 88H93","M22 86H49L68 65","M4 94H96"],[12,85,"M22 86H42M70 56L84 88H93","M22 86L70 56","M4 94H96"],"Lie on your back with knees bent, arms down and feet planted.","Lift your hips until your trunk lines up with your thighs. Pause and lower slowly."],
  calves: [[45,20,"M45 31V56L45 83M45 33L53 63","M45 83V92H59","M30 95H75"],[45,12,"M45 23V48L45 75M45 25L53 55","M45 75V82L59 92","M30 95H75"],"Stand tall with the balls of your feet supported. Keep your knees steady.","Raise your heels as high as comfortable. Pause, then lower with control."],
  cableCore: [[56,25,"M40 61L55 86H25","M40 61L49 37L65 48L59 30","M59 30L80 4"],[74,60,"M40 61L55 86H25","M40 61Q57 39 66 56L65 74L77 65","M77 65L80 4"],"Kneel facing the high pulley and hold the rope beside your head.","Curl your ribs toward your pelvis. Keep hips steady and let your trunk straighten slowly."],
  crunch: [[13,82,"M50 83L68 56L83 85H92","M25 83H50M25 83L45 74","M4 91H95"],[16,63,"M50 83L68 56L83 85H92","M26 69Q33 83 50 83M26 69L47 65","M4 91H95"],"Lie on your back with knees bent, feet down and neck relaxed.","Curl your shoulder blades off the floor. Lower slowly without pulling on your head."],
  knees: [[45,29,"M45 40V62M45 40V7","M45 62V93",hang],[45,29,"M45 40V62M45 40V7","M45 62L62 49L71 69",hang],"Hang from a secure bar. Settle any swing before the first rep.","Draw bent knees toward your chest and curl your pelvis slightly. Lower slowly."],
  legs: [[45,29,"M45 40V62M45 40V7","M45 62V93",hang],[45,29,"M45 40V62M45 40V7","M45 62H78",hang],"Hang with arms extended and legs together. Start still.","Raise your legs forward with knees nearly straight. Lower without swinging."],
  pushup: [[85,43,"M74 49L14 76V84","M74 49L72 84H83","M6 90H94"],[86,68,"M75 70L14 76V84","M75 70L57 61L72 84H83","M6 90H94"],"Place hands just outside shoulder width and keep your body in a straight line.","Bend your elbows to lower your chest. Press the floor away, lifting hips and shoulders together."],
  plank: [[83,45,"M72 51L41 64L26 79M72 51V79H91","M41 64L26 79H11","M6 85H96"],[83,45,"M72 51V79H91","M72 51L12 76V79","M6 85H96"],"Start on forearms and knees with elbows under shoulders.","Extend your legs and hold a straight line from head to heels. Keep breathing."],
};

const exercises: Record<string, [string, string, string?]> = {
  "smith-bench": ["smithBench", "smith-machine-bench-press", "Set the safety stops before loading the bar."],
  "bench-press": ["bench", "bench-press", "Use a spotter or properly set rack safeties."],
  "db-bench": ["bench", "dumbbell-chest-press"],
  "incline-db-press": ["incline", "dumbbell-incline-press"],
  "machine-chest-press": ["chest", "machine-chest-press"],
  "pec-deck": ["fly", "pec-deck"],
  "cable-fly": ["fly", "standing-cable-chest-fly"],
  "reverse-pec-deck": ["reverseFly", "reverse-machine-fly"],
  "db-reverse-fly": ["reverseFly", "reverse-dumbbell-flyes", "Hinge at the hips and keep your back steady."],
  "seated-db-shoulder-press": ["shoulder", "seated-dumbbell-shoulder-press"],
  "machine-shoulder-press": ["shoulder", "machine-shoulder-press"],
  "barbell-shoulder-press": ["overhead", "overhead-press"],
  "side-lateral-raises": ["side", "dumbbell-lateral-raise"],
  "lateral-raise": ["side", "dumbbell-lateral-raise"],
  "cable-lateral-raise": ["side", "cable-lateral-raise", "Use the low pulley, one side at a time."],
  "barbell-shrugs": ["shrug", "barbell-shrug"],
  "db-shrugs": ["shrug", "dumbbell-shrug"],
  "barbell-curl": ["curl", "barbell-curl"],
  "db-curl": ["curl", "dumbbell-curl"],
  "dumbbell-hammer-curl": ["curl", "hammer-curl", "Keep palms facing each other."],
  "hammer-curl": ["curl", "hammer-curl", "Keep palms facing each other."],
  "cable-curl": ["curl", "cable-curl-with-bar"],
  "machine-curl": ["machineCurl", "machine-bicep-curl"],
  "triceps-pressdowns": ["down", "tricep-pushdown-with-bar"],
  "triceps-pressdown": ["down", "tricep-pushdown-with-bar"],
  "overhead-triceps-extension": ["extension", "overhead-cable-triceps-extension"],
  "overhead-triceps": ["extension", "overhead-cable-triceps-extension"],
  "db-overhead-extension": ["extension", "dumbbell-standing-triceps-extension"],
  "seated-cable-row": ["row", "cable-close-grip-seated-row"],
  "chest-supported-row": ["row", "seated-machine-row", "Keep your chest against the pad."],
  "bent-over-row": ["bent", "barbell-row"],
  "smith-row": ["bent", ""],
  "one-arm-dumbbell-row": ["bent", "dumbbell-row", "Brace your free hand on a stable bench."],
  "face-pulls": ["face", "face-pull"],
  "pull-ups": ["pull", "pull-up"],
  "assisted-pullup": ["pull", "assisted-pull-up", "Set the assistance and support your knees on the pad."],
  "lat-pulldown": ["pulldown", "lat-pulldown-with-pronated-grip"],
  "machine-pulldown": ["pulldown", "machine-lat-pulldown"],
  "squats": ["squat", "squat", "Set rack safeties and place the bar across your upper back."],
  "smith-squat": ["squat", "smith-machine-squat", "Set the safety stops and rest the bar on your upper back."],
  "goblet-squat": ["squat", "goblet-squat", "Hold one dumbbell close to your chest."],
  "bodyweight-squat": ["squat", "air-squat"],
  "romanian-deadlifts": ["hinge", "romanian-deadlift"],
  "db-rdl": ["hinge", "dumbbell-romanian-deadlift"],
  "smith-rdl": ["hinge", "smith-machine-romanian-deadlift"],
  "leg-press": ["press", "leg-press"],
  "walking-lunge": ["lunge", "dumbbell-walking-lunge", "Step forward and alternate legs as you travel."],
  "reverse-lunge": ["lunge", "reverse-body-weight-lunges", "Step back, then return to standing."],
  "bulgarian-split-squat": ["split", "bulgarian-split-squat"],
  "leg-extension": ["extendLeg", "leg-extension"],
  "seated-leg-curl": ["curlLeg", "seated-leg-curl"],
  "lying-leg-curl": ["prone", "lying-leg-curl"],
  "leg-curl": ["prone", "lying-leg-curl"],
  "hip-abduction": ["abduct", "hip-abduction-machine"],
  "hip-thrust": ["thrust", "smith-machine-hip-thrust"],
  "barbell-hip-thrust": ["thrust", "hip-thrust"],
  "glute-bridge": ["bridge", "glute-bridge"],
  "calf-raise": ["calves", "standing-calf-raise"],
  "standing-calf-raise": ["calves", "standing-calf-raise", "Hold the dumbbells at your sides."],
  "bodyweight-calf-raise": ["calves", "heel-raise"],
  "cable-crunch": ["cableCore", "cable-crunch"],
  "floor-crunch": ["crunch", "crunch"],
  "hanging-knee-raise": ["knees", "hanging-knee-raise"],
  "hanging-leg-raise": ["legs", "hanging-leg-raise"],
  "push-up": ["pushup", "push-up"],
  "plank": ["plank", "plank"],
};

export function formGuide(id: string) {
  if (!Object.hasOwn(exercises, id)) return null;
  const [key, slug, cue] = exercises[id];
  const [start, finish, setup, action] = movements[key];
  return {
    start, finish, setup: cue ? cue + " " + setup : setup, action,
    url: slug ? "https://www.strengthlog.com/" + slug + "/" : "https://www.muscleandstrength.com/exercises/smith-machine-bent-over-row.html",
    source: slug ? "StrengthLog" : "Muscle & Strength",
  };
}
