# Data

All course and degree information in this folder was compiled from the public [NAU Academic Catalog](https://catalog.nau.edu) for the 2026-2027 catalog year (term code 1267) on December 4, 2026. It is not official and may contain errors. The catalog is the authority; when this data and the catalog disagree, the catalog wins.

## Files

| File | What it holds | Written by |
|---|---|---|
| `meta.json` | Data version, catalog year, program list, class standing thresholds and their source, sources | hand |
| `source/catalog-snapshot.json` | For each course: title, units, sections listed for Fall 2026 to Summer 2027, verbatim requisite wording, attributes, requisite sentences from the description, catalog URL | `scripts/fetch-catalog.mjs` |
| `source/progression-plans.json` | Each degree's "Classic" four-year progression plan, term by term | `scripts/fetch-catalog.mjs` |
| `requisite-logic.json` | The requisite logic for every course in the snapshot, encoded as expression trees (below) | hand |
| `programs/*.json` | Degree requirements: groups, tracks and options, elective lists, notes | hand |

The snapshot stores short factual excerpts (titles, units, offered terms, requisite statements, plan rows). It does not store course descriptions.

## Requisite expressions (`requisite-logic.json`)

Each course has `{ "req": <expression or null>, "notes"?: [...], "textOverride"?: "...", "autoAdd"?: false }`.

| Expression | Meaning |
|---|---|
| `"BIO 181"` | Shorthand for `{ "course": "BIO 181", "timing": "before" }` |
| `{ "course": "X", "timing": "before" }` | X completed in an earlier term (prerequisite) |
| `{ "course": "X", "timing": "beforeOrWith" }` | X completed earlier or taken in the same term (pre- or corequisite) |
| `{ "course": "X", "timing": "with" }` | X taken in the same term, or completed earlier (corequisite) |
| `{ "course": "X", "flag": "..." }` | As above; the flag is shown to the student when this atom is what satisfies the requisite |
| `{ "all": [ ... ] }` / `{ "any": [ ... ] }` | And / or |
| `{ "standing": "sophomore" \| "junior" \| "senior" }` | Class standing (30/60/90 units earned) |
| `{ "program": "HSAHBS" }` | Enrolled in one of this tool's degrees |
| `{ "foundation": "english" \| "math" }` | Foundation English or Math requirement (student reports it; otherwise "check with advisor") |
| `{ "placement": "ALEKS", "min": 50 }` | ALEKS placement score |
| `{ "anyCourseIn": { "subjects": ["SOC"], "levels"?: [100, 200], "minNumber"?: 115, "label": "..." } }` | Any course matching the pattern |
| `{ "manual": "Instructor consent" }` | Cannot be checked; assumed and shown as an advisor question |
| `{ "group": "International Exchange Student Group" }` | A student status this tool does not track; never satisfied by the tool |

Evaluation is three-valued: met, not met, or "check with advisor" (assumed). An `any` is met if one branch is met; an `all` is not met if any branch is not met.

- `textOverride` replaces the snapshot's requisite wording when the course page states requisites without a label.
- `autoAdd: false` keeps the planner from adding a course to a student's list on its own (used for MAT courses: math readiness is reported as a question instead).

**Grade minimums** ("with a grade of C or better") are not encoded. The app tells students that "completed" means passed with the grade their program requires.

## Degree files (`programs/*.json`)

Top-level fields:
- `id`, `name`, `shortName`, `catalogYear`, `catalogUrl`, `progressionPlanUrl`
- `totalUnits`, `majorUnitsText`, `gradeRule`
- `requirements`, `electiveLists`, `notes`
- `planSlots`: maps generic progression-plan rows (such as "Health Science Track Elective") to requirement group ids, so elective slots follow the plan's timing
- `planAliases`: maps course numbers in the progression plan to current ones (`"FW 406": "FW 306"`)

Requirement group types:

| `type` | Fields | Meaning |
|---|---|---|
| `all` | `courses`, `unitsOverride`? | Every course is required. `unitsOverride` fixes the units of a variable-unit course (for example FW 408 at 9) |
| `chooseOne` | `options: [{ id, label, note?, requires?, requirements: [groups] }]` | The student picks one option. `requires` names an option another choice must have (the Public Health OT track requires the PSY statistics route) |
| `chooseUnits` | `units`, `from`? , `fromLists`?, `maxUnits`?, `allowAdvisorCourses`?, `placeholderLabel` | Choose courses from a list until `units` is reached. Unfilled units become 3-unit placeholder slots in the plan |
| `chooseUnitsFilter` | `units`, `filter: { subjects, minNumber?, levels? }`, ... | Like `chooseUnits`, but the list is every course matching the filter |
| `prereqOnly` | `courses`, `note` | Not counted in the major, but required as prerequisites (shown for information; the planner adds them through the requisite closure) |

## How the planner uses the data

1. **Needed courses.** Start from the courses the student's choices require, add extras, then add every prerequisite. At each `any`, the planner uses a route that is already met, otherwise the route that adds the fewest new courses, otherwise the first listed. Routes it cannot plan (an untracked course, a placement score, a student group) are used only when nothing else is possible, and are reported.
2. **Plan.** Courses that must be taken together are bundled. Each term gets `total units - reserved units` (Summer and Winter have their own caps). A course is eligible when its chosen requisites are met at that term. Eligible bundles are placed in priority order. The default order is the progression-plan position, pulled one plan term ahead of any course that needs it; ties go to the longer prerequisite chain, then to courses offered in fewer seasons. Two other orders are also tried (fewer seasons first; longest chain first), and the plan that finishes first is kept. A refinement pass then swaps pairs of courses back toward progression-plan order wherever every affected requisite, season and load stays valid, so a faster ordering does not push introductory courses late. If class standing can never be reached (for example, no credits entered and no units reserved), the affected courses are placed anyway and flagged with a standing warning.
3. **Validation.** Every plan, including one a student edited, is re-checked: requisite order and corequisites (errors), and class standing, offering season and load (warnings).

## Known issues and catalog inconsistencies

These were found while compiling the data. The app shows each one where it applies.

- **FW 430 requires FW 343**, but FW 343 is not in the Fitness Wellness BS requirements or progression plan. The tool adds FW 343 so plans respect the catalog, with a note to ask an advisor.
- **FW 408 lists FW 406**, which is not in the current catalog. The progression plan calls FW 306 "FW 406 Health Coaching Skills". The tool accepts FW 306 and flags it.
- **FW 360W** states its prerequisites under Course Attributes without a "Prerequisite" label. The tool treats them as prerequisites.
- **Allied Health BS:** the progression plan schedules HS 200 and calls it a prerequisite for FW 321, HS 300 and HS 390W, which the current catalog does not support. The plan never schedules HS 205, which HS 390W, HS 404 and HS 410 require, or STA 270/PSY 230 for HS 404. The tool follows the catalog.
- **HA 243 / NTS 335:** HA 243 does not require HA 240 for Nutrition students, but NTS 335 requires both.
- **Math readiness** (MAT 108/110/114, ALEKS) for CHM 130, CHM 151 and STA 270 is reported, not planned.
- **Class standing thresholds** come from the September 2024 version of the Registrar's [Course Numbering and Prefixes](https://legacy.nau.edu/wp-content/uploads/sites/26/Course-Numbering-and-Prefixes_SEP_2024.docx) document. A newer version could not be checked.
- **Offering seasons** come from a single year of section listings.

## Adding a degree

1. Add the plan code to `programs` in `scripts/catalog-scope.json`, and every course its requirements and requisites name to `degree` or `supporting`.
2. Run `node scripts/fetch-catalog.mjs`.
3. Encode each new course in `requisite-logic.json` from the snapshot's `requisiteText`.
4. Write `programs/<name>.json` from the degree page, and add it to `meta.json`.
5. Add its expected unit range to the unit-total test in `tests/data-integrity.test.mjs`, and a case to `tests/scheduler.test.mjs`.
6. Run `node --test` and fix anything the integrity tests report.

## License

The files written by hand for this project (`meta.json`, `requisite-logic.json`, `programs/`, this README) are licensed under [CC BY 4.0](../LICENSES/CC-BY-4.0.txt). The catalog excerpts in `source/` are reproduced for reference and are not covered by this project's licenses. See [NOTICE](../NOTICE).
