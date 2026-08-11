import { describe, expect, it } from "vitest";
import { courseBookSearchUrl, parseCourseBookResults } from "./coursebook";

const HTML = `
<table>
  <tr><th>Term</th><th>Status</th><th>Class Section</th><th>Class Title</th><th>Instructor(s)</th><th>Schedule & Location</th></tr>
  <tr>
    <td>26F</td><td>Open</td><td>MECH 2310.001</td>
    <td>Statics (3 Semester Credit Hours)</td><td>Alex Engineer</td>
    <td>Monday & Wednesday<br>10:00am - 11:15am ECSW 1.315</td>
  </tr>
  <tr>
    <td>26F</td><td>Full</td><td>ENGR 2300.002</td>
    <td>Linear Algebra for Engineers (3 Semester Credit Hours)</td><td>Jamie Matrix</td>
    <td>Tuesday & Thursday<br>1:00pm - 2:15pm ECSS 2.201</td>
  </tr>
</table>`;

describe("UTD CourseBook parser", () => {
  it("builds a public current-term search URL", () => {
    expect(courseBookSearchUrl("MECH 2310")).toBe("https://coursebook.utdallas.edu/search/now/mech2310");
  });

  it("extracts section status, title, instructor and schedule", () => {
    const classes = parseCourseBookResults(HTML, "MECH 2310");
    expect(classes).toHaveLength(2);
    expect(classes[0]).toMatchObject({
      term: "26F",
      status: "Open",
      section: "MECH 2310.001",
      title: "Statics (3 Semester Credit Hours)",
      instructor: "Alex Engineer",
    });
    expect(classes[0].schedule).toContain("ECSW 1.315");
  });

  it("ignores non-result rows", () => {
    expect(parseCourseBookResults("<table><tr><td>No course sections matched your search criteria.</td></tr></table>", "nothing")).toEqual([]);
  });
});
