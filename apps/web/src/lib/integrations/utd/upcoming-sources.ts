export interface UtdUpcomingSource {
  id: string;
  label: string;
  officialUrl: string;
  description: string;
  primary?: boolean;
  liveInFeed?: boolean;
}

export const UTD_UPCOMING_SOURCES: UtdUpcomingSource[] = [
  {
    id: "comet-calendar",
    label: "Comet Calendar",
    officialUrl: "https://calendar.utdallas.edu/",
    description: "Official campus-wide events, talks, career programs and activities.",
    primary: true,
    liveInFeed: true,
  },
  {
    id: "utd-clubs",
    label: "UTD Clubs",
    officialUrl: "https://clubs.utdnebula.com/events",
    description: "Public student-organization events from Nebula Labs' UTD Clubs directory.",
    primary: true,
    liveInFeed: true,
  },
  {
    id: "bass-events",
    label: "Bass Events",
    officialUrl: "https://bass.utdallas.edu/events/",
    description: "Performances, exhibitions, screenings and Bass School programming.",
    primary: true,
    liveInFeed: true,
  },
  {
    id: "urec-events",
    label: "UREC",
    officialUrl: "https://urec.utdallas.edu/programs/events/",
    description: "Recreation, fitness and special events, often with food, shirts or prizes.",
    primary: true,
    liveInFeed: true,
  },
  {
    id: "athletics-events",
    label: "Athletics",
    officialUrl: "https://utdcomets.com/calendar",
    description: "Official Comets schedules and home games.",
    primary: true,
    liveInFeed: true,
  },
  {
    id: "academic-calendar",
    label: "Academic Calendar",
    officialUrl: "https://www.utdallas.edu/academics/calendar/",
    description: "Registration, census, withdrawal, break, exam and semester dates.",
    liveInFeed: true,
  },
  {
    id: "innovation-events",
    label: "Innovation",
    officialUrl: "https://innovation.utdallas.edu/",
    description: "Startup, pitch, founder and entrepreneurship opportunities.",
    liveInFeed: true,
  },
  {
    id: "honors-events",
    label: "Honors",
    officialUrl: "https://honors.utdallas.edu/",
    description: "Hobson Wildenthal Honors College and National Merit programming.",
    liveInFeed: true,
  },
  {
    id: "student-emails",
    label: "Student Emails",
    officialUrl: "https://sites.utdallas.edu/emails/1883-2/",
    description: "Public university-wide student announcements, opportunities and deadlines with explicit upcoming dates.",
    liveInFeed: true,
  },
  {
    id: "acm-utd",
    label: "ACM UTD",
    officialUrl: "https://acmutd.co/events",
    description: "Direct public ACM UTD calendar for computing, workshops, research, industry and community events.",
    liveInFeed: true,
  },
  {
    id: "student-affairs-events",
    label: "Campus Traditions",
    officialUrl: "https://studentaffairs.utdallas.edu/traditions/",
    description: "Large annual traditions and seasonal campus programs.",
  },
  {
    id: "weeks-of-welcome",
    label: "Weeks of Welcome",
    officialUrl: "https://weeksofwelcome.utdallas.edu/",
    description: "Fall welcome events and beginning-of-semester activities.",
  },
  {
    id: "iweek",
    label: "iWeek",
    officialUrl: "https://iweek.utdallas.edu/",
    description: "International Week programs and cultural events.",
  },
  {
    id: "homecoming",
    label: "Homecoming",
    officialUrl: "https://alumni.utdallas.edu/connect/events/homecoming/",
    description: "Homecoming, HomeFest and related campus traditions.",
  },
];

export const UTD_PRIMARY_UPCOMING_SOURCES = UTD_UPCOMING_SOURCES.filter((source) => source.primary);
export const UTD_MORE_UPCOMING_SOURCES = UTD_UPCOMING_SOURCES.filter((source) => !source.primary);

export function utdUpcomingSourceById(id: string): UtdUpcomingSource | undefined {
  return UTD_UPCOMING_SOURCES.find((source) => source.id === id);
}
