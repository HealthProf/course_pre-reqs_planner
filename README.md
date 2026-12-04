# Course Path Planner (Unofficial)

A small web app that helps students see which courses are left in their degree, which prerequisites and corequisites those courses pull in, and one possible order to take them in, semester by semester.

> **This is not an official Northern Arizona University tool.** It is a student-built planning aid. It is not affiliated with, endorsed by, sponsored by, or maintained by NAU. Course data was compiled from the public NAU Academic Catalog (2026-2027) on December 4, 2026 and may be incomplete, out of date, or wrong. **Always confirm your plan with your academic advisor and your official degree audit.**

## What it does

1. **Program (optional).** Pick one of the supported degrees and any track or option, or choose "No program" and build your own course list. You can also enter credits earned, Foundation English/Math status and an ALEKS score so the tool can check standing and placement requisites.
2. **Courses taken.** Mark each course as not taken, in progress, or completed.
3. **What you still need.** Progress for each requirement group, every remaining course (including prerequisites the degree list does not name), each course's requisites as they stand today with the exact catalog wording, and anything the tool cannot check.
4. **Semester plan (optional).** A term-by-term plan built from the requisites, the official four-year progression plan, and your load. You can move any course; the rest of the plan is rebuilt around it and re-checked. Plans can be printed (with the disclaimer on the page), saved to a backup file, or shared as a link.

### Degrees covered (2026-2027 catalog)

| Plan code | Degree |
|---|---|
| HPBSX | Public Health, BS |
| HSNUFBS | Health Sciences - Nutrition and Foods, BS |
| HSFITWBS | Health Sciences - Fitness Wellness, BS (standard and accelerated BS/MS Athletic Training pathways) |
| HSAHBS | Health Sciences - Allied Health, BS (degree completion) |

## What it does not do

Please read this before relying on a plan.

- **Only the 2026-2027 catalog.** Students under an earlier catalog year may have different requirements.
- **General Studies, Foundation and elective requirements are not tracked.** The planner keeps a number of units free each term for them (you choose how many) and estimates whether the total reaches the degree minimum.
- **Grades, GPA, upper-division unit minimums and residency rules are not checked.** "Completed" means you passed with the grade your program requires.
- **Offering seasons are an estimate** from the sections listed for Fall 2026 through Summer 2027. Schedules change every year.
- **Class standing is estimated** from the credits you enter plus the planned and reserved units, using 30/60/90 units for sophomore/junior/senior standing ([NAU Registrar, Course Numbering and Prefixes, September 2024](https://legacy.nau.edu/wp-content/uploads/sites/26/Course-Numbering-and-Prefixes_SEP_2024.docx)).
- **Some requisites cannot be checked**, such as instructor consent, program milestones, admission to another program, or math courses and placement scores the tool does not plan. The tool lists them as questions for your advisor.
- **Transfer equivalencies are not handled.** Mark the NAU course your transfer credit counts as, if you know it.
- **The planner is a heuristic.** It tries a few orderings and keeps the one that finishes first, but it does not guarantee the shortest possible plan.

## Privacy

Everything runs in your browser. Your selections are saved in your browser's local storage on your device and are never sent to a server. A share link carries your selections inside the link itself (after the `#`), which browsers do not send to the web server; anyone who has the link can read what is in it.

## Using it locally

The app is plain HTML, CSS and JavaScript modules with no build step. Browsers do not load the data files from a page opened directly from disk, so serve the folder with any static web server:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## Tests

The logic modules are tested with Node's built-in test runner (Node 22 or later):

```bash
node --test
```

The tests cover the requisite evaluator (truth tables for real courses), the needed-course closure, the scheduler (every degree and option plans without requisite errors; corequisites share a term; Summer, reserved units, pins and season limits are respected), state handling (share links and backup files), and data integrity (every course named in a requisite's catalog wording appears in its encoded logic and the reverse, no prerequisite cycles, unit totals match the catalog for every option).

## Publishing on GitHub Pages

In the repository settings, open **Pages**, choose **Deploy from a branch**, and select the `main` branch and the `/ (root)` folder. The `.nojekyll` file tells Pages to serve the files as they are.

## Refreshing the catalog data

```bash
node scripts/fetch-catalog.mjs
```

This rewrites `data/source/catalog-snapshot.json` and `data/source/progression-plans.json` for the courses and plans listed in `scripts/catalog-scope.json`. After a refresh, review the diff, update `data/requisite-logic.json` and the program files by hand where the catalog changed, update `data/meta.json`, and run `node --test`; the data-integrity tests flag requisite wording that no longer matches the encoded logic. See [data/README.md](data/README.md) for the file formats and how to add a degree.

## Reporting a data error

Open an issue with the course or degree, what the tool shows, what the catalog says, and a link to the catalog page. Catalog inconsistencies found while building the tool (for example, FW 430 requiring FW 343, which the Fitness Wellness degree does not list, and FW 408 naming a retired FW 406) are documented in [data/README.md](data/README.md).

## License

- **Code** (HTML, CSS, JavaScript, scripts, tests): [Apache License 2.0](LICENSE).
- **Data and written content** created for this project (encoded requisite logic, degree requirement files, documentation, interface text): [Creative Commons Attribution 4.0 International](LICENSES/CC-BY-4.0.txt).

Both licenses let anyone use, change and share this work, and both require credit when the work or a modified version is shared: keep the [NOTICE](NOTICE) file and credit "Course Path Planner (Unofficial) by HealthProf and contributors" with a link to this repository, and say what you changed.

These licenses cover this project's own work. Course titles, requisite wording and degree requirements quoted from the NAU catalog remain the property of their owner, and the university's names and marks belong to the university. This section describes the project's licensing choices and is not legal advice.

Copyright 2026 HealthProf and contributors.
