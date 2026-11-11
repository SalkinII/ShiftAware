# ShiftAware — User Manual

> **Scope:** This manual is written for people who operate the ShiftAware UI — organizers (admins) and team members (volunteers). It is derived from the application as of 2026-09-01. If labels or steps differ from what you see, the UI is the authority; please open a documentation PR to sync this manual.
>
> For developer and deployment information see the root `README.md` and `docs/`.

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [Concepts and lifecycle](#2-concepts-and-lifecycle)
3. [For organizers](#3-for-organizers)
4. [For volunteers](#4-for-volunteers)
5. [Troubleshooting](#5-troubleshooting)
6. [Further reading](#6-further-reading)

---

## 1. Introduction

ShiftAware helps small event teams plan and assign shifts fairly and privately. Organizers design the schedule and run an automated allocation; team members vote on which shifts they prefer without exposing their real names to the system.

This guide walks through every screen in plain language. You do not need to read any technical documentation to use the tool — this manual is enough. If you are curious about the system design or want to contribute code, see `docs/PROJECT-OVERVIEW.md` as a starting point.

---

## 2. Concepts and lifecycle

### Key terms

| Term | What it means in plain language |
| ---- | ------------------------------- |
| **Festival** | One whole event (e.g. "Summer Fest 2026"). It holds the question library and the shift-template library. |
| **Trade** | A working area inside a festival, such as Bar, Gate or Stage. Shifts, members and assignments belong to one trade. |
| **Shift template** | A reusable recipe for a type of shift — its name, color, and default capacity. Templates are created once and reused across trades. |
| **Shift** | A concrete slot in the schedule: a specific start/end time on a specific day, tied to a template. |
| **Lane** | A horizontal section on the schedule calendar, derived from the template name. Each template type gets its own lane. |
| **Preference** | A vote a team member casts on a shift: **Want** or **Don't want**. Visible to the organizer; used by the allocation engine. |
| **Assignment** | A team member confirmed for a specific shift, either by the algorithm or by manual organizer action. |
| **Trade status** | The lifecycle stage of a trade. It controls what actions are available at any given time (see table below). |

### Trade lifecycle

Trades move through five stages in order. Organizers advance (or revert) the status from the Shift Schedule page.

```
PLANNING → OPEN FOR PREFERENCES → ASSIGNING → FINALIZED → COMPLETED
```

| Stage | Who acts | What can happen |
| ----- | -------- | --------------- |
| **Planning** | Organizer | Create and edit shifts; register team members for the trade |
| **Open for preferences** | Team members | Vote Want / Don't Want on each shift |
| **Assigning** | Organizer | Run the allocation algorithm; review and adjust results |
| **Finalized** | Organizer | Manual reassignments only (e.g. late drop-outs) |
| **Completed** | Nobody | Read-only archive; revert to Finalized if a late change is needed |

> Stages can be moved backward as well as forward. Use the status transition buttons on the Shift Schedule page.

---

## 3. For organizers

Organizers access the admin area via the left sidebar (desktop) or the slide-out menu (mobile). The sidebar contains four sections: **Event Setup**, **Shift Schedule**, **Team Management**, and **Audit Log**.

Before starting, choose the trade you are working on with the trade switcher in the top header (desktop) or the mobile menu. The switcher lists the trades you can manage, grouped by festival.

---

### 3.1 Event Setup — `/admin/setup`

Use this page to configure the event, define shift templates, and set team attribute definitions. It has three tabs.

**Festival and trades tab**

1. Choose or create the festival, then set its name, start date and end date. Then add the trades (for example Bar, Gate and Stage) inside it.
2. Set the **Trade admin password** and the **Member password** of the trade. These fields appear when you edit a trade. Team members sign in with the member password, and trade admins with the trade admin password.
3. Save your changes.

> **Who sets which password.** The global admin sets the **Festival admin password** on the festival form. A festival admin, or the global admin, sets the trade admin and member passwords. See [Logging in](#41-logging-in--login) for what each password opens.

**Shift Templates tab**

Shift templates define the categories of work at your event (e.g. "Bar", "Gate", "Info Desk").

1. Click **Add template** to create a new template.
2. Enter a name, choose a color, set the default capacity (staff slots per shift), and optionally set a desirability score (1–5, where 5 is the most in-demand).
3. Assign the template to the current trade so it appears as a lane on the schedule.
4. To edit or remove an existing template, use the controls next to each entry in the list.

**Team Attributes tab**

Attributes are extra properties you can collect from team members for this trade (e.g. "Do you have a first-aid certificate?"). The algorithm can use these to enforce staffing constraints. Questions live in a festival library that every trade of the festival shares.

1. The tab lists the festival's library. Tick a question to ask it of this trade's members, then choose **required** or **optional**.
2. A festival admin or the global admin clicks **Add Attribute** to add a question to the library and choose its type: **Boolean (Yes/No)**, **Single Select**, **Multi Select**, **Free Text**, or **Availability Window**. They can also edit a question, or delete it from this trade.
3. Members will be prompted to fill in any required attributes when they select this trade on the identity page (or an organizer can fill them in — see **Trade Members tab** below).

> **Setting when a member arrives, leaves, or is unavailable.** This is not a separate feature — it is the **Availability Window** attribute type. Create one attribute of this type (e.g. named "Availability") and the allocation algorithm will hard-block any shift that falls outside it:
> - **Availability windows** — one or more arrive/leave time ranges. If any are set, a member can only be assigned to shifts that fall *entirely inside* one of their windows.
> - **Daily blackouts** — one or more per-date hour ranges (e.g. "no shifts July 12, 22:00–06:00"). A member is blocked from any shift that *overlaps* a blackout at all.
>
> Both lists are optional and independent; a member can have windows only, blackouts only, both, or neither (no constraint = available for everything). Values are set per member from the **Trade Members tab**, not here — this tab only defines the attribute once per event.

---

### 3.2 Shift Schedule — `/admin/shifts/schedule`

This is the main scheduling workspace. It shows all shifts for the selected trade and lets you advance the trade status.

**List view vs. Calendar view**

- **List view** (default): all shifts in a card list. Good for an overview and for creating individual shifts with a form.
- **Calendar view**: a lane-based timeline canvas. Good for visualising the full schedule and dragging shifts into place.

Switch between views using the list / calendar icons in the top-right toolbar.

**Creating shifts (Planning stage only)**

1. In list view, click **Define New Shift** to open the creation form in the sidebar.
2. Select a template (required when templates are assigned to the trade).
3. Set the start date/time. The end time is calculated automatically from the template's default duration; adjust it if needed.
4. Set **Staff Capacity** and **Score (1–5)**, then click **Register Shift**.

In calendar view you can also drag a template card from the **Template Palette** (the row of colored cards above the canvas) onto the timeline to create a shift at that position.

> Shifts can only be created or deleted while the trade is in the **Planning** stage. Once you publish shifts (move to "Open for preferences") the form is hidden and delete buttons are disabled.

**Editing a shift**

Click the arrow icon on a list-view card, or click a shift block on the calendar canvas, to open the **Shift Properties** panel on the right. You can edit start/end time, capacity, desirability score, and the list of assigned members (aliases and avatars). Per-member role labels are not shown in the UI; the system still stores roles for allocation behind the scenes.

**Advancing the trade status**

The current status badge and action button appear at the top-right of the page. The button label changes at each stage:

| Current status | Button label |
| -------------- | ------------ |
| Planning | **Publish Shifts** → moves to Open for preferences |
| Open for preferences | **Close Preferences** → moves to Assigning |
| Assigning | **Finalize Schedule** → moves to Finalized |
| Finalized | **Mark Complete** → moves to Completed |

A **Back to …** link lets you revert one stage when corrections are needed.

**Swap requests (organizer)**

Team members can request shift swaps from **My Schedule**; you review those requests on **Shift Schedule** while the trade is in **Assigning** or **Finalized**.

- **Calendar view:** With no shift selected, pending and matched swap requests appear in a panel on the **right**. The sidebar stays **collapsed** until there is at least one request; when the queue becomes empty or the trade moves to another stage, the sidebar **collapses smoothly** (no empty card).
- **List view:** The same queue appears only in **Assigning** and **Finalized**, and only when there is something to show.
- Use **Approve** or **Decline** on each request as appropriate.

**Running allocation (Assigning stage)**

Allocation is triggered from the **Team Management** page → **Allocation & Distribution** tab, not from this page. Once allocation has run, come back here to review assignments per shift and make manual adjustments via the Shift Properties panel.

**Exporting the schedule (calendar view)**

In calendar view, click **Export** and choose **Export as PNG** (a snapshot image) or **Export as PDF Table** (a printable day-by-day table).

---

### 3.3 Team Management — `/admin/team`

This page has four tabs: **Member Directory**, **Trade Members**, **Allocation & Distribution**, and **Availability Heatmap**.

**Member Directory tab**

All team members across every trade are shown here (not scoped to the currently selected trade). Each card displays the member's alias and avatar. Use the search box to filter by alias.

- Click the avatar to open the **Profile Detail** card (read the profile, edit alias, avatar, and attributes).
- Click the deactivate icon (user-X) to mark a member inactive. This removes their assignments, preferences, and registrations for trades that are not yet completed (history on completed trades is kept). Reactivating a member reverses the deactivation, but any removed assignments must be reassigned — they are not restored automatically.
- Inactive members show a red "Inactive" badge and a reactivate button (user-check).
- Click **Export Mapping** to download a PDF table with columns for alias and a blank "Real Name" column (the avatar emoji is left out — PDF fonts can't render it). Fill this in locally to maintain a private record of who each alias belongs to. Keep the file off the system.

**Trade Members tab**

Shows all members registered for the currently selected trade. Click a member avatar to open their **Profile Detail** card, which shows attributes when present; from the card you can edit alias, avatar, and trade attributes — including **Availability Window** attributes.

- For an **Availability Window** attribute, use **Add availability window** to add an arrive/leave time range, or **Add blackout** to add a per-date blocked-hour range. Each row has its own **Remove** button.
- Newly registered members are also prompted for any attributes immediately after registration; you can skip that prompt and fill it in later from the Profile Detail card.

> Team members register themselves via the identity page. You do not need to create profiles for them — they self-onboard using their chosen alias and avatar.

**Allocation & Distribution tab**

Configure constraints for the allocation algorithm and trigger allocation here.

1. Set fairness weight and preference weight (sliders 0–100) to balance fair distribution against member preferences.
2. Set **Max shifts per person** and **Min rest hours** between shifts.
3. Add **Attribute rules** to enforce staffing constraints (e.g. "all Bar shifts require first-aid attribute").
4. Click **Save Configuration** to save your settings.
5. Run the algorithm from the **Availability Heatmap** tab (see below); this tab only saves settings.
6. Review results on the Shift Schedule page; make manual adjustments as needed via the Shift Properties panel.

**Availability Heatmap tab**

A matrix of every registered member versus every shift in the trade, for manual review and click-to-assign adjustments.

- Each cell shows a member's eligibility for a shift (eligible, preferred, assigned, conflicting, or blocked). Hover any cell to see the reason (e.g. blocked by max shifts, capacity, an overlapping shift, a filter rule, or an Availability Window constraint).
- Click a cell to assign or unassign that member; clicking a blocked cell asks for confirmation before overriding the constraint.
- Filter by shift type, member name, or a team attribute using the controls above the grid. The attribute value dropdown lists every value the attribute definition allows (e.g. both Yes/No for a Boolean attribute, or all defined choices for a Select/Multi Select attribute) — not just values already used by a member.
- When the trade is in the **Assigning** stage, the toolbar above the grid runs the algorithm: **Preview all** shows proposed assignments in the grid without saving them; tick members (checkboxes) and click **Preview N selected** to preview just those members. **Commit preview** saves the result, **Discard** drops it, and **Export PDF** downloads the distribution report. If data changed since the preview, committing is refused with "Data changed since preview, preview again"; preview again.

---

### 3.4 Audit Log — `/admin/audit`

Every create, update, delete, and assignment action is logged here with a timestamp, the acting member's alias, and a before/after diff.

**Filtering**

Use the filters at the top to narrow by:
- **Action** (Create, Update, Delete, Manual Swap, Assignment Run, etc.)
- **Entity type** (Shift, Team Member, Assignment, Preference)
- **Date range**
- Free-text **Search**

**Rollback**

Most logged actions have a **Rollback** button that undoes the change. Rollback entries themselves are logged and cannot be rolled back again.

**Exporting**

Click **Export CSV** to download the current filtered view as a spreadsheet.

---

## 4. For volunteers

Team members access ShiftAware via a web browser. No account creation is required — you log in with your trade's member password and choose your alias.

---

### 4.1 Logging in — `/login`

Every sign-in uses one password. The password decides what you can open, and the page you land on follows from it:

| Password | Who uses it | Lands on |
| -------- | ----------- | -------- |
| **Member password** | Team members of one trade | Select Your Identity (`/app/identity`) |
| **Trade admin password** | Organizers of one trade | Shift Schedule (`/admin/shifts/schedule`) |
| **Festival admin password** | Organizers of every trade in one festival | Event Setup (`/admin/setup`) |
| **Global admin password** | Platform administrators, set by the deployment | Event Setup (`/admin/setup`) |

1. Open the ShiftAware URL provided by your organizer.
2. Enter your **Password** in the field labelled Password.
3. Click **Sign In**. If the password is wrong, the page shows "Access Denied" with the reason. After several failed attempts you must wait before trying again.

![Login screen](images/1-1-login.png)
*Login screen — enter the password your organizer gave you for your trade.*

**Who sets which password.** The global admin sets each festival's admin password. A festival admin sets the trade admin and member passwords of the trades in that festival, and the global admin can set them too. Nobody can read a password back, and no two passwords can be the same, so each one opens exactly one place.

**Join another trade.** If you work in more than one trade, open the trade switcher in the header and go to **Join another trade**. Enter that trade's **Trade password** and click **Join**. Your selected profile is registered in that trade and you move into it; if the trade has questions you have not answered, you answer them first. The switcher's list shows only the trades your profile is registered in.

---

### 4.2 Selecting your identity — `/app/identity`

After logging in with a member password you land on the **Select Your Identity** screen. Organizers land on the Event Setup or Shift Schedule page instead (see [4.1](#41-logging-in--login)).

![Identity — member list](images/1-2-identity-members.png)
*Identity selection — choose your alias from the list.*

1. Find your alias (avatar + name) in the list and click it.
   - If this is your first time: click **Create New Profile**, enter an alias and choose an avatar emoji, then submit. Your organizer can link your alias to your real name using the pseudonym mapping export.
2. After selecting your alias, choose the **trade** you are working in (for example Bar, Gate or Stage).

![Identity — trade selection](images/1-3-identity-events.png)
*Trade selection — pick the trade you are working in.*

3. If the trade has required attributes (e.g. a first-aid certificate, or an **Availability Window** stating when you can work), a prompt appears. Fill in the fields and submit.
4. You are redirected to the **My Schedule** page.

> Your identity choice is stored in the browser for the session. If you switch devices or clear the browser, you will need to select your identity again.

---

### 4.3 Viewing your schedule and voting preferences — `/app/calendar`

The **My Schedule** page has two views: **My Shifts** and **Full Schedule**.

**My Shifts view** (default)

Shows your shifts and any preferences you have set, in one chronological list. Each card shows the
shift name, date, and time range. A small colored dot indicates your preference: green = you want
this shift, red = you don't want it.

![Calendar — My Shifts](images/1-4-calendar-myshifts.png)
*My Shifts — your personal assignment list.*

When the trade status is "Open for preferences," a three-state toggle appears on each card:
- **Want** — you want this shift (green)
- **Neutral** — no preference (removes any existing preference record)
- **Don't want** — you don't want this shift (red)

After the schedule is finalized, the toggle is hidden and only your assigned shifts are shown.
Shifts you had preferences on but were not assigned to no longer appear in this view.

Click **Request Swap** on any of your assigned shifts to open the swap request modal (see below).

**Full Schedule view**

Shows the complete trade schedule as a lane calendar. All shifts are visible across all lanes (shift types).

![Calendar — Full Schedule](images/1-6-calendar-fullschedule.png)
*Full Schedule — the complete lane calendar for the trade.*

- When preferences are open, click any shift block to open the **Preference panel** on the right.
  Use the three-state toggle (Want / Neutral / Don't want) to vote. Selecting Neutral removes
  a previously set preference.
- Use the **Coverage** and **Member** filters above the calendar to focus on specific staffing states or colleagues.
- The preference legend at the top of the view explains the dot colors: green = you want this
  shift, red = you don't want it. A green ring around a card means the shift is assigned to you.

**Requesting a shift swap**

1. In the My Shifts view, click **Request Swap** on the shift you want to trade.
2. A modal lists all other shifts in the trade that you are not already assigned to.
3. Select the shift you would like to swap to and confirm.
4. The organizer reviews swap requests and approves or declines them on **Shift Schedule** (`/admin/shifts/schedule`) while the trade is in **Assigning** or **Finalized** (see **Swap requests (organizer)** above).

![Swap modal](images/fix-2-swap-modal-myshifts.png)
*Swap request modal — select the shift you want to swap to.*

---

## 5. Troubleshooting

**I cannot see any shifts on the calendar.**

The trade may still be in the Planning stage. Shifts are only visible to team members after the organizer publishes them (moves the trade to "Open for preferences"). Ask your organizer to confirm the trade status.

**The preference voting buttons are not showing.**

Preferences can only be submitted while the trade is in the "Open for preferences" stage. If you do not see Want / Don't Want buttons, the organizer has either not yet opened preferences or has already closed them. Contact your organizer.

**My shifts list is empty even though the schedule is finalized.**

1. Make sure you selected the correct identity and the correct trade on the identity page.
2. If you recently switched browsers or devices, your identity selection was lost. Go to `/app/identity` and reselect your alias and trade.
3. Ask your organizer to confirm that your alias is registered for the trade and that assignments have been run.

**I see "No trade selected" on the calendar page.**

You reached the calendar without selecting a trade. Go back to `/app/identity` and complete the trade selection step.

**I created a profile but my alias does not appear in the list.**

Profile creation may have failed silently. Refresh the identity page. If the alias still does not appear, try creating it again with a slightly different alias (duplicates are not allowed). Report the issue to your organizer.

**The organizer says lanes are missing on the schedule.**

Each lane corresponds to a shift template assigned to the trade. If a template has not been assigned to the trade in Event Setup → Shift Templates, its shifts will not appear on the calendar. The organizer should go to Event Setup and assign the missing template to the trade.

**The algorithm produced empty or very few assignments.**

Common causes: (1) not all team members have been registered for the trade — the organizer should check Team Management; (2) the trade is not in the Assigning stage — allocation requires that status; (3) one or more members have an **Availability Window** attribute set that excludes most of the schedule (e.g. a blackout covering the whole trade). Use the **Availability Heatmap tab** and hover a blocked cell to see the exact reason before re-running.

**A shift shows as "Fully Staffed" but I see empty slots.**

The capacity field may have been set incorrectly. The organizer can update the shift's capacity from the Shift Properties panel in the calendar view (Planning or Finalized stage).

**I submitted a preference but it does not appear.**

Preferences are saved immediately on click. Refresh the page. If it still does not appear, the trade may have moved out of "Open for preferences" before your click was processed. Contact your organizer.

**The swap request modal says "No available shifts to swap to".**

All other shifts either already have you assigned, or no shifts exist in the trade yet. Contact your organizer if you believe this is wrong.

---

## 6. Further reading

- **This manual** — the document you are reading.
- **Project overview (for developers):** `docs/PROJECT-OVERVIEW.md`
- **Questions or corrections:** open a documentation PR or contact your team organizer.
