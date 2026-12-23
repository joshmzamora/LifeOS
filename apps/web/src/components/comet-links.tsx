import { ArrowUpRight, BookOpen, CreditCard, GraduationCap, LayoutGrid, Library, MapPin } from "lucide-react";

// The eLearning address follows UTD's Canvas sign-in. UTD asks students to reach Orion via Galaxy.
export const COMET_LINKS = [
  { label: "Canvas", hint: "eLearning", href: "https://elearning.utdallas.edu/", icon: GraduationCap },
  { label: "Galaxy", hint: "Orion · Polaris", href: "https://utdallas.edu/galaxy/", icon: LayoutGrid },
  { label: "CourseBook", hint: "Classes", href: "https://coursebook.utdallas.edu/search", icon: BookOpen },
  { label: "Comet Card", hint: "GET", href: "https://get.cbord.com/utdallas/", icon: CreditCard },
  { label: "Map", hint: "Campus map", href: "https://map.utdallas.edu/", icon: MapPin },
  { label: "Library", hint: "McDermott", href: "https://library.utdallas.edu/", icon: Library },
];

export function CometLinks() {
  return (
    <nav className="comet-links" aria-label="Comet links">
      <strong>Comet links <ArrowUpRight size={14} aria-hidden="true" /></strong>
      {COMET_LINKS.map(({ label, hint, href, icon: Icon }) => (
        <a key={label} href={href} title={hint + " · Opens in a new tab"} target="_blank" rel="noopener noreferrer">
          <Icon size={18} aria-hidden="true" />{label}
        </a>
      ))}
    </nav>
  );
}
