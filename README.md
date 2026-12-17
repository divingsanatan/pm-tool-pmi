# Sprint Control

Sprint Control (public name **Sprint Control by Diving Sanatan**) is a project management app built on PMI practice: sprints and a backlog, a work breakdown, earned value (PV / EV / AC, SPI / CPI, forecasts), budget with reserves and baselines, change control, capacity and leave, dependencies, RACI, a RAID log, an activity log and downloadable reports.

- Live app: https://pm-tool-pmi.vercel.app/
- Stack: React 18 + Vite, Supabase (Postgres, Google sign-in, realtime, storage), hosted on Vercel.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # node --test tests/*.test.mjs (merge, dependency gate, WIP limits)
npm run build    # production build in dist/
npm run preview  # serve the build locally
```

Without the Supabase variables below the app runs in **local mode**: no sign-in, everything is saved in this browser's `localStorage`.

## Environment variables

Copy `.env.example` to `.env.local` and fill in:

| Variable | What it is |
| --- | --- |
| `VITE_SUPABASE_URL` | The Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | The Supabase publishable (anon) key |
| `VITE_INVITE_ONLY` | Optional. Leave unset (invite-only, the default). Set to `false` to let any Google account in (see Sign-in below) |

Only the publishable key belongs in the browser. Never put a `service_role` or secret key in these variables or in the repository. `.env*` files are git-ignored.

## Deploy (Vercel)

- Build command `npm run build`, output folder `dist`. Pushes to `main` deploy to production.
- Set both variables above in Vercel for **Production** and **Preview**. A deployment without them runs in local mode (no sign-in).
- In Supabase (Authentication > URL configuration) add the production URL and the Vercel preview URL pattern as redirect URLs, or Google sign-in will return to the wrong place.
- `vercel.json` rewrites `/privacy` and `/terms` to the static pages in `public/`. Do not switch to `cleanUrls`: it redirects `.html` files and breaks the Google Search Console file `public/googlec686e92fadae9380.html`, which must stay.

## Sign-in, roles and access

- **Sign-in is Google only** (`src/components/CloudGate.jsx`). Signed-out visitors see a public home page (`src/components/CloudScreens.jsx`, `src/landing.css`) with links to the Privacy Policy and Terms (`public/privacy.html`, `public/terms.html`). There is no email and password form.
- **Invite-only** (`src/lib/gate.js`, on by default): after Google sign-in, someone who is not an Admin and has no login on any project (no grant in the Stakeholders **Login** column or the Stakeholder directory, and no pending invitation) is signed out at once and the home page tells them to ask the admin for an invite. Being listed in the directory without a login does not count. The database enforces the same rule on its own: an uninvited account reads nothing and can save nothing (0009, 0010, 0013). To open the app to the public later, set `VITE_INVITE_ONLY=false` in Vercel and redeploy.
- **Try the demo:** the home page has a **Try the demo** button. It opens the app in local mode with sample data saved only in this browser (its own storage key, so it never mixes with real work) and sends nothing to Supabase. A bar on every screen offers **Start over** and **Exit demo**.
- **Roles** (`src/lib/access.js`): **Admin** for the whole app; per project **Project Manager**, **Team member** or **Viewer**.
  - Admin and Project Manager: everything in the project, including Budget, Change control and Stakeholders.
  - Team member: edits work items, RACI and RAID, and can download and import work items as CSV. Does not see Budget, Change control, settings, rates or budget-based figures.
  - Viewer: read only, same hidden parts as a Team member, and no CSV download or import.
- **Enforced by the database**, not just hidden on screen: members and viewers load projects through `load_projects()`, which strips budget data, and every save goes through `save_project()`, which puts the protected parts back (migrations 0010 / 0011). Nobody can change a project's owner (0009).
- **Giving logins:** in the **Stakeholders** tab, the **Login** column (next to Name) invites a stakeholder by email. Admins can grant Project Manager, Team member or Viewer; Project Managers can grant Team member or Viewer. The invitation takes effect on the person's first Google sign-in. Admins also have a Stakeholder directory shared across projects.
- **My work and View as:** the Dashboard has a **My work** card with the signed-in person's own items and hours (never money). Admins and Project Managers can use **View as** to see any stakeholder's progress.

## What the app does

ClickUp-style workspace:


- **Left sidebar**: projects, each with its sprints and a Backlog. `+` adds a project or sprint, `⋯` renames or deletes, a red badge shows unfinished tasks. An Admin can reorder projects with **Move up** / **Move down** in a project's `⋯` menu (works on phones too). The order is shared: it is saved as each project's `position` in Supabase, so everyone sees the same order on every device (no migration needed; Project Managers, Team members and Viewers cannot change it). On phones it becomes a slide-out menu.
- **List columns** (also the WBS): the **＋** at the end of the header, or **View > Columns shown**, adds or removes columns (WBS, Assignee, Start, Due, Priority, Effort, Progress, Status, ID, Type, Completed on, Parent item); each header also has a ▾ to hide that column, and you can drag a header to move the column (WBS and Name stay first). The choice and order are a view setting kept in this browser (`lib/listCols.js`).
- **Sprint view** (click a sprint; tasks can have several assignees and the project has custom, editable statuses): List and Board layouts, search, group by status / assignee / priority, assignee filter, inline add, status / assignee / priority menus, subtasks, drag and drop on the Board, task drawer (description, dates, effort, move between sprints), summary cards (tasks added, % assigned, missing effort), and an "unfinished tasks" banner on a Done sprint with one-click move to the next sprint or the Backlog.
- **Backlog** (click it in the left menu): not a sprint. A flat holding area for work items that are not planned yet, with no statuses, no dates and no Board. Group by priority or assignee, and use **Move to sprint** on any item to plan it (it starts at the first open status). Moving work back to the Backlog clears its status. Backlog items are left out of the Timeline, the Dashboard delivery counts and the project's auto week count; the RACI still lists them under "Backlog" for the entire project.
- **Project view** (click the project name): Dashboard, Stakeholders, Budget, RACI, RAID log, Change control, Timeline and Activity. Budget, Change control and Stakeholders are shown to Admins and Project Managers only.
  - **Timeline:** driven by the sprint tasks, with Zoom (Day / Week / Month) and Range (Whole project / one Sprint / Custom dates), a sprint band, a today marker and a Today button.
  - **Budget:** project length (the start is the earliest sprint start and the end is the latest date in the plan, neither is typed in; the number of weeks follows them), a **Labour budget** (pick stakeholders, set each one's hourly rate and the capacity they have for the project; shared with RACI), planned line items that repeat per week / month / sprint or once, and an **Actual costs ledger**. "Actual cost to date" is the sum of the ledger. Entries can be added inline, pasted from a spreadsheet, and viewed by week, month, sprint or cost element against the plan.
  - **Stakeholders:** the single list of people (name, optional role). Work items, RACI and the labour budget all pick from it; names can only be added or renamed here.
- **Capacity planner** (Stakeholders tab, Sprint dashboard, project Dashboard):
  - **Capacity and availability** (Stakeholders): per person *hours per day*, *focus factor %* and *allocation %* (the same number as the Budget's Capacity %). Effective hours per day = hours per day x focus x allocation.
  - **Team leave** (Stakeholders): a month grid, one row per stakeholder. Click a day to cycle leave > half day > working, or add a range with a type and note. Weekly off days and holidays stay shared by everybody in the Working calendar.
  - **Leave guard:** work cannot be allocated to a stakeholder on leave. A work item cannot be assigned to someone who is on leave for every working day of its dates, and its dates cannot be moved onto an assignee's leave. Partial overlap is allowed with a warning, and those days are left out of the person's capacity. The assignee menu greys out blocked people.
  - **Sprint dashboard:** the Off days card shows every stakeholder's leave day by day, and a **Capacity plan** card shows effective capacity, assigned work, utilisation, leave impact, plan vs capacity, a daily team-capacity chart, a per-stakeholder table and plain-language insights.
  - **Project Dashboard:** a **Capacity outlook** with capacity vs work per sprint, a stakeholder x sprint utilisation heat map, leave in the next 30 days and the main warnings.
  - **RACI:** every work item of every sprint (and the Backlog) is listed automatically; only the roles can be marked. Filters: Entire project, a Sprint, a Week, a Month, or Custom dates (a work item belongs to a period when its dates overlap it). Stakeholder columns come from the Stakeholders list.

- **Sprint toolbar:** one row with Search, Group by (status, assignee, priority, tags, due date, none), **Filters** (assignee, type, tags, levels), **View** (columns shown, wrap names, expand / collapse all), **Set up** (statuses, work item types, tags) and **+ Task**.
- **Board and WIP limits** (`src/lib/wip.js`, `src/components/StatusManager.jsx`): each Board column shows its item count and estimated hours. Each status can have an item limit and an hours limit (finished statuses have none). Going over asks first; with the project's strict setting the move is refused. Only the lowest-level items count, so a parent and its children are never counted twice.
- **Sprint Done rule:** a sprint can be marked Done only after its unfinished work items are moved to the next open sprint or the Backlog (one click from the warning).
- **Dependencies** (`src/lib/deps.js`, `src/tabs/DependencyView.jsx`): finish-to-start, start-to-start, finish-to-finish and start-to-finish links with lead / lag, plus external dependencies. Each one gets a matching RAID entry. Changing a status in a way that breaks a dependency shows a warning first.
- **Tags** on work items, with a tag manager, tag filter and group by tag.
- **Attachments** on work items (`src/lib/attachments.js`): images and documents (PDF, Office, OpenDocument, TXT, CSV, RTF, Markdown), up to 25 MB each, kept in a private Supabase Storage bucket that follows the project's roles.
- **Change requests linked to work** (`src/lib/crLinks.js`): change requests list the work items and RAID items they affect. After a baseline, a new sprint starts as a **draft sprint** (`src/lib/drafts.js`) tied to its change request and becomes a real sprint when the request is approved.
- **Import and export:** work items can be imported from CSV (up to 500 rows, with a preview of new / update / skipped rows) and downloaded as CSV from the sidebar "⋯" menu of each sprint and the Backlog; the Activity log exports to CSV.
  - **Who gets it:** Admins, Project Managers and Team members get both Download and Import work items (CSV). Viewers get neither, and see no "⋯" menu on sprints or the Backlog. Rename, Delete sprint, Add sprint and Delete draft stay Admin and Project Manager only.
- **Reports** (`src/lib/report.js`, `reportCharts.js`, `reportPdf.js`, `reportMd.js`, `ReportDialog.jsx`): the **Report** button in the project header or on a sprint downloads a PDF or Markdown report for the entire project, one sprint or custom dates, with a choice of sections.
  - **Page one is a dashboard:** status (overall, schedule, cost), six figure tiles (progress, SPI and CPI gauges, forecast finish, forecast cost, open risks), a burn-up chart in hours with the forecast finish and its likely range, work items by status, up to three written insights, the decisions needed and the milestones.
  - **Then one page per area:** Schedule and delivery (sprint progress, planned and done hours by sprint), Work and team (overdue items, workload by person), Cost (earned value against actual cost, budget position, whether the contingency reserve covers the forecast overrun plus the expected cost of risks, cost by element), Risks and changes (risk grid, top risks, change requests, open issues). The full tables follow under **Detail tables**, then **How the figures are calculated**.
  - **Written insights** are fixed rules over the report's own figures, not AI: schedule slip and late sprints, a drop in the delivery rate, a cost overrun against the reserve and unbudgeted spend, one person holding a large share of the open work, high risks without a response and overdue RAID items. Each ends with a suggested action.
  - **Who gets what:** Admins and Project Managers get the full status report. Team members and Viewers get a **delivery report**: the same dashboard with no money figures and no SPI or CPI, and no Cost section. These figures are removed from the report model itself (`buildReport(S, { noCost: true })`), on top of the database already withholding budget data from those roles.
  - **Markdown** cannot draw charts itself, so the file carries Mermaid charts (burn-up and work by status; shown as charts on GitHub, GitLab, Notion and Obsidian, and as code elsewhere), text bars made of block characters that read anywhere, and the insights as `> [!CAUTION]` / `> [!WARNING]` callouts.
- **Live sync and merging** (cloud mode): changes from other people arrive live (Supabase realtime, plus a light check every 20 seconds). If two people save the same project at once, the edits are merged item by item (`src/lib/merge.js`) instead of one overwriting the other; if both changed the very same field, the later save wins.
- **Phones** (`src/mobile.css`, `src/components/MobileNav.jsx`): bottom navigation bar, two-line work items with tap to open details, sprint list and Backlog with the Name column pinned while other columns swipe sideways, a List (agenda) view of the Timeline with a switch back to the Gantt, compact RACI cards and Budget tables, 16px inputs to avoid iOS zoom.

## Supabase

One row per project in `public.projects` (the whole project as JSONB, with a `rev` number for safe saves) and one row per user in `workspaces` for navigation. Membership, invitations, the directory and attachments have their own tables and bucket.

Migrations live in `supabase/migrations/`. Several were run by hand in the Supabase SQL editor, so the Supabase migration history does not list all of them; each file is safe to run again.

| File | What it does |
| --- | --- |
| 0001_init_workspaces_and_projects | Projects and workspaces tables, row-level security |
| 0002_enable_realtime | Live updates on both tables |
| 0003_google_login_roles | Google login, Admins, project members and invitations |
| 0004_stakeholder_directory | Admin-only stakeholder directory across projects |
| 0005_directory_logins | Link directory entries to accounts and invite from there |
| 0006_pm_directory_access | Project Managers can read the directory and add people |
| 0007_work_item_attachments | Private attachments bucket with role-based access |
| 0008_attachments_documents_and_images_only | Attachments limited to images and documents |
| 0009_lock_project_owner | Nobody can change a project's owner; access only through a role |
| 0010_protect_budget_data | Budget data hidden from members and viewers by the database; saves through `save_project()` |
| 0011_protect_budget_data_keep_nulls | Fix to 0010 so protected data is restored exactly |
| 0012_my_people | Returns the signed-in person's own stakeholder in each project (for My work) |
| 0013_invite_only_access | Uninvited accounts can do nothing: fixes `grant_access()` letting anyone grant logins, `workspaces` rows only for people with access (`has_app_access()`), drops unused table privileges |

On the first sign-in with an empty cloud the app offers to import the work saved in this browser or start with sample data.

A new migration goes in this folder with the next number and must be applied to the live project before the code that needs it is deployed.

**Free plan note:** the Supabase project is on the Free plan: no automatic backups, and it pauses after 7 days without activity.

## Known limits

- Not built: calendar and mind map views, comments, notifications, time tracking, integrations, chat.
- Data is stored per browser in local mode; sharing and roles need the Supabase settings.
- `seed.js` holds the sample workspace used by "Reset to sample data".

## Detailed behaviour

### Work items, types and the WBS

- Every sprint (and the Backlog) holds a flat list of work items. Each item has a **type** (`type`) and an optional **parent** (`parent`, the id of another item in the same list). The order of the list is the order of siblings, so the tree needs no extra storage and nothing changes in Supabase.
- **Types** are per project and editable (the *Types* button on a sprint's List view or any type badge > *Manage types*): Milestone, Epic, Feature, Story, Task, Subtask and Bug come standard, add your own with a name, icon letter and colour. *Milestone* = a point in time (no effort, left out of earned value). *Needs RACI* = whether the RACI completeness check expects an A and an R for that type. A new child gets the next type down (Epic > Feature > Story > Task > Subtask).
- **Roll-up** (`src/lib/hier.js`, run inside `normalize`): a parent's effort is the sum of its children, its start is the earliest child start, its due date the latest child due date, and its status and progress are calculated from the children (weighted by effort, else equally). Those fields are read-only on a parent (shown with a Σ). A parent keeps its own estimate only while none of its children has hours. Earned value, late counts and sprint totals use the lowest-level items only, so nothing is counted twice.
- **Sprint List view** (the work breakdown lives here; the separate WBS tab and the sprint WBS view were merged into it): numbered WBS codes (1, 1.1, 1.1.1), expand / collapse (and Expand all / Collapse all), show N levels, type filter, search, group by status / assignee / priority / none. Columns: WBS, name, assignee, start, due, priority, effort, progress bar, status. The name is edited in place; keyboard: Enter adds an item below, Tab / Shift+Tab indent and outdent, Alt+Up / Down reorder; drag the grip to reorder or drop onto an item to nest. Parents show rolled-up (Σ) dates, hours, progress and status, and a Total row closes the list. The Backlog keeps its own list.
- Deleting, moving or duplicating an item applies to everything below it. Old checklist subtasks are converted to real child items of type Subtask the first time a project loads.

### Activity log

- **Activity tab** (next to Change control) lists everything that happens in the project, newest first, each entry with the exact time it happened (to the second, in your local time; hover for the full timestamp), who did it, and what changed (for example *T-4 “Login”: Status To do → In progress*). It updates live and highlights new entries for a few seconds.
- It is built by comparing the project before and after every edit (`src/lib/activity.js`, called from the store), so any screen or action is covered: work items (create, delete, move, nest, rename, status, assignees, priority, dates, effort, description, RACI), sprints, stakeholders, budget lines, the budget team, cost entries, RAID items, change requests and baselines, statuses, work item types, project settings, and data imports and exports. A parent that becomes Done because its children are done is logged too. A bulk change (one action touching 4 or more items) is one entry. View settings (selected week, timeline zoom) are not logged.
- Stored in `project.activity` (inside the same project data, nothing to change in Supabase). The latest 1000 events are kept; **Export CSV** saves the log. The History section of a work item shows that item's own changes.

### Rules for values

- **Effort in hours is never negative.** The field refuses a negative number (it snaps back and flags the cell), bulk "Set effort" will not apply one, and anything negative that arrives through an import or an old file is set to 0.

### Planning, budget, change and RAID rules

- **Dates stay inside the sprint** (`src/lib/sprintGuard.js`, wired in `src/store/useTasks.js`): a work item cannot be dated outside its sprint. An edit that would do so (task date, bulk date, or shrinking the sprint's own dates) is held back and a notice asks: set the date inside the sprint, move the item to a new sprint (or the existing sprint that covers the date), or move it to the Backlog. Cancel keeps things as they were. Moving an item into a sprint pulls its dates inside that sprint. Older data that is already outside shows a banner with the same three choices.

- **Sprint plan** (`New sprint` form in `src/components/UI.jsx`, panel at the top of `src/tabs/SprintView.jsx`): a sprint can only be created from a form that requires a name, start date, end date and planned hours (hours are typed by the user). All four stay editable on the sprint page. The sprint page shows start, end, planned hours, work item hours (live total of the sprint's work items and how much is done) and the difference. Sprints without planned hours (older data, or created by the "move to a new sprint" choice) are highlighted and listed under Needs attention on the Dashboard, as is a sprint whose work items exceed its planned hours.

- **Planned value from sprint hours** (`sprintShares`, `workPlan` in `src/lib/calc.js`): each sprint's share of the project budget (BAC) is its planned hours divided by the planned hours of all sprints, so the shares add up to 100% automatically (two sprints of 42.5 h are 50% each). Planned value is placed on the sprint's own dates (spread over the weeks by days). Earned value is the sprint's done work item hours against its planned hours, capped at the sprint's share, counted in the week each item was marked done. A sprint without planned hours falls back to its work item hours and is flagged. The Budget tab is not changed by any of this.
- **Sprints after the baseline need a change request** (New sprint form in `src/components/UI.jsx`): once the project has a baseline, a new sprint must be added through a change request. Pick an open one, or raise a new one in the same form (title, cost change, schedule change). The sprint is linked to it (`sprint.crId`) and all work items in that sprint are listed on the request automatically. The same form is used when the date rule offers "Move to a new sprint".
- **New baselines include the approved change** (`implement` in `src/store/useChange.js`): the new baseline is the previous baseline plus the request's approved cost and approved days (budget at completion and finish date), with scope and the sprint plan taken from the live plan. When you click Implement, a confirmation dialog shows the old and new budget and finish date. If the Budget tab does not already hold the approved cost, you choose: add it as one cost line named after the request, or say you have updated the Budget yourself. Nothing is added to the Budget without that choice. Baselines also record the sprint plan, and the Dashboard flags sprints added since the baseline.

- **Labour budget after the baseline** (`labourControl` and `claimLabour` in `src/lib/change.js`, labour table and planned budget in `src/tabs/Budget.jsx`): a baseline records who was in the labour budget and what each person costs. After that, the baseline's labour budget is the allowance. Replacing someone at the same or a lower cost needs no change request, and budget freed up by removing people is used first. Only the amount above the baseline's labour budget has to be claimed through a change request, for exactly that difference. Adding a stakeholder that would go over opens a dialog to link an open request (its cost change grows by the difference) or raise a new one; the same prompt appears as a banner if hours or rates are raised later. New resources are listed separately in the planned budget and marked in the labour table with the request number. A baseline made before teams were recorded shows a one-click "Record current team" prompt; nothing is enforced until you do it.

- **Weekly tracker removed.** The Weekly tracker tab, its typed Planned %, and the weekly earned-value engine behind the old Dashboard (`wk`, `agg`, `workPlan`, `rng` and the Week / Sprint / Custom range picker) are gone. `src/tabs/Weekly.jsx` is still in the repository but nothing imports it. Planned value always comes from the sprint plan.
- **Dashboard is real time** (`projectEvm` and `evmSeries` in `src/lib/calc.js`, `src/tabs/Dashboard.jsx`): one whole-project view, as of today, recalculated on every change, every minute and when the tab is shown again. There is no week, sprint or custom range. BAC is the live work budget (Budget tab). PV = sum over the sprints of sprint budget x share of the sprint's working days gone (today counts; off days are skipped); the sprint budgets are BAC x each sprint's share of the planned hours, so they add up to BAC. EV = sum over the sprints of sprint budget x done hours / planned hours (at most 100% per sprint). AC = cost entries dated today or earlier, plus undated ones; entries dated later are shown apart until their date. SPI = EV/PV, CPI = EV/AC, SV = EV-PV, CV = EV-AC, EAC = BAC/CPI, ETC = EAC-AC, VAC = BAC-EAC, TCPI = (BAC-EV)/(BAC-AC). The Budget and reserves card also shows where the forecast lands against the contingency and management reserves, and Needs attention warns when the forecast passes the work budget, the cost baseline or the total project budget. The budget makeup chart uses whole-project amounts (labour plus every line, one-time items included), so it adds up to BAC. The S-curve is cumulative by day: planned runs to the end of the plan, earned and actual stop at today. The Needs attention list no longer compares a week's cost with an even weekly budget; it flags sprints without dates (a sprint can never start before the project, because the project start is the earliest sprint start) (their budget is left out of planned value).
- **Sprint hours rules** (`guardHours` and `guardSprint` in `src/store/useTasks.js`, `hoursLocked` and `hoursCrOf` in `src/lib/sprintGuard.js`): a sprint's work items can never add up to more than its planned hours, and the planned hours can never go below the work items. Every edit that changes hours (typing effort, adding an item with effort, moving or duplicating items into a sprint, changing planned hours) is checked on a dry run first. An edit that would go over is held back and the user chooses: move the new or edited item to the Backlog, keep it and move suggested lower-priority open items instead (not started, lowest priority first), or move it to a new sprint (the New sprint form opens with the hours filled in and asks for a change request once the project has a baseline). After the first baseline, the work item hours and the planned hours of a baselined sprint can change only with a change request, raised or linked on the spot and kept on the sprint as `hoursCrId` until that request is implemented; moving items out to the Backlog and adding items with no hours need none.
- **Working calendar and off days** (`src/lib/offdays.js`, `src/components/WorkCalendar.jsx` on the Budget tab, `OffDays` in `src/tabs/SprintView.jsx`, the New sprint form in `src/components/UI.jsx`): a day inside a sprint is off for one of two reasons: a weekly off weekday (`meta.weeklyOff`, 0 = Sunday) or a holiday or shutdown range (`holidays`: `{ id, label, from, to }`). Both are managed only in the Working calendar on the Budget tab. Sprints show them on a view-only day strip (nothing is clickable); the older per-sprint off days (`sprint.offDays`) are retired and ignored. When a work item's start or due date lands on an off day, `useTasks` shows a warning toast (`warnOffDays`) but still saves the change. Working days = calendar days - off days. `sprintEvm` uses working days for the days in the sprint and the days gone, so planned %, PV, SPI and the status follow them; `projectEvm` and the S-curve (`evmSeries`) read the same figures, so the Dashboard follows too (the planned line stays flat over an off day). Off days show in amber on the sprint's day strip. Off days outside the sprint's dates are dropped by `normalize`, a sprint with every day off is flagged in Needs attention, and a project with no off days behaves as before. Earned %, the budget and the labour budget are unchanged.
- **Sprint performance panel** (`sprintEvm` in `src/lib/calc.js`, `SprintPanel` in `src/tabs/SprintView.jsx`): the Dashboard tab of every sprint page (next to List and Board) shows Plan (start, end, planned hours, sprint budget), live progress (work item hours, planned %, earned %, status) and earned value (PV, EV, AC, SPI, CPI), all as of today and recalculated on every change and every minute. Planned % is the working days of the sprint gone (today counts) divided by the working days in it (calendar days minus the sprint's off days); earned % is done work item hours divided by planned hours, at most 100%; PV and EV are the sprint budget (BAC times its share of the planned hours) times those percentages; AC is the cost entries dated inside the sprint up to today; SPI is EV over PV and CPI is EV over AC. A "How these numbers are calculated" section on the page shows each step with the sprint's own numbers and lists the cost entries counted. Status is Complete, Overdue, or by SPI Ahead / On track / At risk / Behind.

- **Contingency and management reserve** (`reserves` in `src/lib/calc.js`, rows in `src/tabs/Budget.jsx`): two built-in lines at the bottom of the planned budget line items, defaults 10% and 5% of the work budget. They cannot be deleted. Until a baseline exists the percentages can be edited and the amounts follow the work budget. From the first baseline on they are locked: percentages and amounts are the baseline's own (`baseline.reserve`), are carried unchanged into every later baseline, and cannot be edited in the Budget tab (the store and `normalize` also restore them). Structure: work budget (BAC) + contingency = cost baseline; + management reserve = total project budget. Earned value, SPI and CPI stay measured against the work budget (BAC). A baseline made before reserves existed gets its reserves recorded from its own budget at completion.

- **Changing reserves through a change request** (`reserveAfter` in `src/lib/change.js`, Impact assessment in `src/tabs/ChangeDrawer.jsx`): once a baseline locks the reserves, a change request can set a new contingency and/or management reserve percentage (leave a field blank to keep it). The drawer and the Implement dialog show old and new reserve amounts and the total project budget. On implement the new baseline applies the new percentage to its own work budget (BAC after the request's approved cost); a reserve the request leaves blank is carried over unchanged. The percentages are fixed once the request is decided, so what was approved is what is implemented. **Dashboard and Change tab:** the Dashboard has a Budget and reserves card (work budget, contingency, cost baseline, management reserve, total project budget, reserve used and left, and a bar with actual cost marked); the Needs attention list warns when actual cost goes above BAC (contingency in use) or above the cost baseline (management reserve in use). The Change tab shows the total project budget next to the baseline budget, and a Reserves column in the baseline history.

- **RAID log** (`src/tabs/Raid.jsx`, `src/raid.css`): an overview on top (KPIs across every RAID type, type cards that filter the log, a Needs attention list and the risk matrix, all from `src/lib/raidInsights.js`) and a full-width log below (search, owner, status, sort; ID, type, description preview, owner, rating, status, due, flags). Clicking a row, an ID, or an ID in the risk matrix opens the item in a drawer grouped into Basics, Description, How serious is it (1-5 pickers with live score, EMV and exposure), If it happens, and Response. A new item opens straight away. Description and Response use `src/components/RichText.jsx` (bold, italic, underline, links, bullet list; smart paste and auto-links). Each stores cleaned html (`descHtml`, `respHtml`, sanitized by `src/lib/richtext.js`: only b/i/u/a/p/br/lists, only http(s) and mailto links, no attributes) next to a plain-text copy in `desc` / `resp`, which the change requests, activity log and list previews keep using.
- **RAID insights** (`src/lib/raidInsights.js`): an open item needs attention when it is overdue, due within 7 days, a High-rated risk, without an owner, a risk or issue without a response, or not reviewed for 30 days. The Dashboard's RAID card and the RAID tab both read `raidInsights(S)`.

## Project layout

```
src/
  main.jsx, App.jsx        entry point and layout (sidebar, header tabs, lazy-loaded tabs)
  *.css                    styles (styles.css base, mobile.css phones, one sheet per feature)
                           spacing: stacked sections (stat cards, cards, grids) sit in <main> or a
                           .sections wrapper, both spaced by --gap-section (18px); don't add one-off margins
  store/                   StoreContext (state, cloud sync, merge) and actions: useTasks, useCosts, useChange, useDeps, useTags, useCrLinks, useAttachments
  lib/                     logic without React: calc (earned value), budget, change, capacity, deps, wip, merge, access, cloud, report*, migrate, seed...
  components/              shared pieces: Sidebar, Header, MobileNav, CloudGate / CloudScreens (sign-in), LoginAccess, MyWork, StatusManager, ReportDialog...
  tabs/                    SprintView, Board, BacklogView, DraftSprint, Dashboard, Stakeholders, Budget, Raci, Raid, Change, Timeline, Activity
public/                    favicons, privacy.html, terms.html, Search Console file
supabase/migrations/       database changes (see the table above)
tests/                     node:test files run by npm test
```

## How data flows

- Everything lives in one workspace object: `{ v: 3, projects: [...], nav: {...} }`. Each project holds its sprints, backlog, budget, people, RACI and RAID.
- `const { S } = useStore()` gives the **current project**. Change it with `update((project) => { ... })`; use `updateW((workspace) => { ... })` to touch the projects list.
- In local mode it is saved to `localStorage` under `sprint-control-v3`; in cloud mode each project is saved to Supabase (debounced, about 1 second, only changed projects) and this browser's local copy is left untouched as a backup. Data saved by the earlier single-file version (`sprint-control-v2`) is migrated automatically on first load: each WBS phase becomes a sprint, and a task's status comes from its old percent complete.
- Task status maps to percent complete in `lib/tasks.js` (To do 0, In progress 50%, In review 80%, Done 100%). Change `STATUSES` there to adjust roll-ups.
- Stakeholders live in `project.people` (name, hourly rate `rate`, project capacity `cap`; for the capacity planner also `hpd` hours per day, `focus` focus factor 0-1 and `leaves: [{ id, from, to, type, label, half }]`). All of it sits inside the project JSON, so no Supabase migration is needed. The maths is in `lib/capacity.js`. The Budget's labour budget is just a list of which stakeholders are included (`project.team = [{ person: id }]`), so the rate edited in Budget or RACI is the same number. The Budget's "Capacity for project" starts as the stakeholder's allocation % but is its own value: typing one stores it on the budget row (`project.team[i].cap`), and it is then never changed by the allocation or by assigned work items (reset returns it to following the allocation). Old budget rows are migrated into stakeholders automatically.
- RACI roles live on each task (`task.raci`, keyed by person id), so the chart always matches the sprints. The RACI shows only stakeholders, work items and roles; rates and capacity are managed in Budget. Work items cannot be typed into RACI: rows added there by earlier versions are converted into Backlog tasks automatically.
- Work items can have several assignees (`task.assignees`, a list of stakeholder ids; subtasks have a single `person`). Statuses are per project (`project.statuses`: label, colour, `done`, `pct`) and edited from the Statuses button or the status menu; deleting a status moves its tasks to another one. Every work item can be given a status, parents included (click the status pill in the List, drag a row into another status group when grouped by Status, drag a card on the Board, the drawer, or the bulk bar; all go through `setStatus()` in `useTasks.js`). A parent shows a status calculated from its child items until one is set by hand (`task.statusSet`); "Automatic (from child items)" in its status menu hands it back to the roll-up. A parent's progress is added up from its child items; a status set by hand counts as at least its "Counts as" % (In progress shows 50% even while the children are at 0%), except Done, which stays at what the children add up to. Earned value always comes from the lowest-level items only. Closing an item that still has open child items asks whether to close them too.
- **Budget structure:** work budget (team labour + line items) + contingency reserve = **BAC** (budget at completion, the cost baseline); + management reserve = total project budget. BAC includes the contingency and excludes the management reserve. `workBudget()` is the work budget, `projectBAC()` the live BAC, `planBAC()` the baseline's BAC (what PV, EV, SPI, CPI, EAC and the sprint budgets use). A baseline stores `bac` (incl. contingency), its frozen `reserve`, and `incl: true`; baselines saved before this change are converted once on load by `normalize()`.
- **Schedule baseline:** a baseline records the real sprint dates (`b.sprints`, and `b.end` = the latest sprint end), never "previous finish + approved days". After the first baseline, a sprint's dates can move freely inside the dates it was baselined with; moving outside them needs a change request, linked or raised from the date edit (`sprint.dateCrId`). Sprints of one project can never overlap. The approved days on a request are checked against the real dates when it is implemented.
- Actual cost is `project.ledger` (date, element, description, amount). Weekly, monthly and sprint figures are always calculated from it, never typed twice.
- The number of weeks is always computed from the data in `normalize()` (`meta.weeksMode` no longer exists). Earned value is derived in `workPlan()` / `wk()` in `calc.js`; old typed `earnPct` values stay in saved data but are ignored. Data saved by earlier versions is migrated automatically (typed weekly costs become ledger entries; old RACI rows move onto their tasks).

