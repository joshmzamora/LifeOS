/** The website: what Pod is, a demo, and a choice of Home Screen icons. */
import { FrontDoor } from "@/components/front-door";
import { DEFAULT_ICON } from "@/lib/brand/mark";

export default function Get() {
  return <FrontDoor served={DEFAULT_ICON} />;
}
