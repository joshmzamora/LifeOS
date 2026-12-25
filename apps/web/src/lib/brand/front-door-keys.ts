/** Device-wide, not per profile, and outside "lifeos." so Josh's profile doesn't adopt them (profile-storage.ts). */
/** Which icon the installed app was added with. */
export const ICON_KEY = "pod.icon.v1";
/** Someone chose "Just look around" in this browser, so "/" opens the app from now on. */
export const FRONT_DOOR_KEY = "pod.front-door.v1";
/** Session only: this launch of the installed app has played its opening. iOS starts a new session with every launch. */
export const OPENED_KEY = "lifeos.opened.v1";
