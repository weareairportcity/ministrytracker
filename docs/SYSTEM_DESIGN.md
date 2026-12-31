# Ministry Tracker: System Design

Status: draft for approval, 31 December 2026. "Ministry Tracker" is a working name.
Items marked **[Assumed]** were not stated by the church and are listed together in section 14.

## 1. What we are building

A church management system for The Airport City Church, built in phases. Phase 1 covers:

- the church structure, its leaders and its members
- attendance for Sunday and midweek services
- cell and fellowship meeting reports, with offering and photo
- reminders, deadlines and fees for missed submissions

It runs in the browser on phones and laptops, installs to the home screen, and lets leaders work without a connection. App Store and Play Store versions come later from the same code.

### Rules that shape everything

1. **Nothing is hard-coded.** Levels, units, roles, services, weeks, deadlines, fee rates and member fields are data that people edit in the app.
2. **Record people, not totals.** Every total is worked out from named records.
3. **History never changes.** Moving a member or changing a leader does not rewrite past reports.
4. **Only what was published can be missed.** No published week or service means no deadline and no fee.
5. **Phone first, offline first.** A leader can finish a report with no signal.

## 2. Church structure

```mermaid
graph TD
  C[Church] --> P[PFCC]
  P --> G[Group]
  G --> F[Fellowship]
  F --> L[Cell]
  L --> M[Members]
  C --> CC[Children's Church]
  CC --> CL[Cell]
```

- A **level** is a kind of unit (PFCC, Group, Fellowship, Cell). Admins can add, rename and reorder levels.
- A **unit** is one actual group, such as "Empowered Cell 2". It has a level and a parent. Levels can be skipped, as Children's Church does.
- Every member belongs to exactly one cell. Leaders of higher units also have a home cell, so nobody is counted twice.
- A leader can create units, leaders and logins **anywhere below their own unit**, but not beside or above it.
- Units are archived, not deleted, once they have history.

**Starting data:** the 2 PFCCs, Children's Church, 5 groups and 29 fellowships in TACC web can be imported once. After that they are ordinary editable records. Cells are created by the leaders above them.

## 3. People and access

### Two kinds of account

| | Unit account | Personal account |
|---|---|---|
| For | Any unit with a leader | Admin, Pastor, Staff, External |
| Belongs to | The unit, so it survives a change of leader | The person |
| Sign in | Unit username + password, then SMS code | Phone + password, then SMS code |

### Unit sign-in

1. Enter the unit's username and password.
2. Choose who you are: the leader or an assistant. Only part of each phone number is shown.
3. Enter the code sent to that person's phone.

This keeps the shared login you asked for, while every action still records **which person** did it.

- The device stays signed in for 90 days **[Assumed]**.
- Someone who leads several units gets a switcher and does not sign in again.
- **Changing a leader** ends the old term, starts the new one, signs out the old leader's devices and requires a new password, in one step. Reports and fees stay with the unit.

### Roles

Roles are editable sets of permissions. These are the starting ones:

| Permission | Admin | Pastor | Staff | External | Unit leader |
|---|---|---|---|---|---|
| View everything | Yes | Yes | Yes | Yes | Own unit and below |
| Manage units, leaders and members | Yes | Yes | Yes | No | Own unit and below |
| Publish weeks and services | Yes | Yes | Yes | No | No |
| Enter online totals | Yes | Yes | Yes | No | No |
| Review "no meeting" and late-sync cases | Yes | Yes | Yes | No | No |
| Reopen a closed report for a unit | Yes | Yes | Yes | No | No |
| Edit fee rates, deadlines and roles | Yes | Yes | Yes | No | No |
| Confirm offering received | Named recipient | Named recipient | Named recipient | No | No |
| **Waive a fee** | No | **Yes** | No | No | No |

Because admins and staff can edit roles, one safeguard is fixed: **only someone who already holds the waive permission can grant it**. Otherwise anyone could give it to themselves.

External accounts are read-only. By default they see totals, not members' phone numbers or birthdays **[Assumed]**.

## 4. Members

Fields come from the Membership Database template:

| Field | Notes |
|---|---|
| Name | Required |
| Contact | Required. A guardian's number is allowed for children |
| Cell | Filled in from the leader's cell |
| Designation | Editable list: PCF Leader, Assistant PCF Leader, Cell Leader, Assistant Cell Leader, BSCT, Member (default) |
| Residence, School/Work, Email | Can be added later |
| Birthday | Day and month needed, year optional |
| Date joined church | Full date, or month and year |
| Foundation School status | Completed, In Progress, Yet to Start |
| Consistency | Green, Yellow, Red. Calculated, see below |

- New members are **active immediately**.
- Adding someone while taking attendance asks only for name and number (and the cell, if there are several). From the next day the cell leader is reminded, by notice and text between 9am and 8pm, at most once a week per cell, until residence, school or work, birthday and date joined are filled in.
- Only name and contact block saving; other fields show as "details to complete" **[Assumed]**. Admins can change which are required.
- A matching phone number shows a warning with the existing person. It does not block, because families share phones.
- The template can be filled in and imported, with a preview of errors before anything is saved.

**Consistency** is calculated from the last 8 services the member was expected at: Green 75% or more, Yellow 40–74%, Red below 40% **[Assumed]**. The thresholds are editable. It appears as a word with a filled, half-filled or empty dot, keeping the interface monochrome.

### Visitors and first timers

- **Visitor:** there for that day only. Name and number are saved. They don't join the cell list, and a returning visitor can be picked again.
- **First timer:** joining permanently. They count as a first timer at that service, then become a member of the cell from the next one.
- **Total attendance = members present + visitors + first timers** **[Assumed]**.

## 5. Weeks and services

An admin publishes a **week** before leaders can report. A week has a name ("Week 2"), dates, and:

- **Meetings:** cell, fellowship, both or neither. Default is both.
- **Services:** any number, each with its own details.

| Service field | Example |
|---|---|
| Name and type | "Sunday Service", type Sunday. Types are editable |
| Date, start time, venue | 3 January, 9:00am, Main Auditorium |
| Mode | Onsite, online, or both |
| Who attends | Whole church (joint), or chosen units |
| Reminder and due time | Filled from defaults, editable |

- **Joint service:** one service for the whole church.
- **Split services:** first service for PFCC 1, second for PFCC 2, or any other units, chosen each time.
- The app warns if a unit is assigned to no service, or to two of the same type on one day.
- **Online:** staff enter one overall total. It is shown separately from onsite, since the same person could be in both.
- **Watching online counts as absent** in the cell's attendance, because cells report onsite services. If a unit such as Online Fellowship is not expected onsite, leave it off that service and its members are not marked absent.
- If someone attends a different service from their cell's, the leader can still mark them present and pick which one.

**So a forgotten week does not stop everyone:** the next week is drafted automatically from the last one, and admins are reminded until it is published.

Cancelling a service cancels its deadlines and any fees it caused. Once fees have been charged, only someone who can waive fees can cancel it. Changing its time moves its deadlines.

## 6. What leaders submit

| Submission | Sent by | Contains |
|---|---|---|
| Service attendance | Each cell | Marks for each member, visitors, first timers |
| Cell meeting report | Each cell | Attendance, offering amount, who received it, photo |
| Fellowship meeting report | Each fellowship | Attendance for the whole fellowship, offering amount, who received it, photo |

For a fellowship meeting, **the fellowship leader does everything**: marks every member (listed by cell), then enters the offering and photo. Cell leaders have nothing to submit for it. Each mark still belongs to the member's cell, so totals by cell also work.

### Life of a submission

```mermaid
stateDiagram-v2
  [*] --> Expected: week published
  Expected --> Submitted: sent before due time
  Submitted --> Submitted: edited before due time
  Expected --> NoMeeting: "no meeting" + reason
  NoMeeting --> Excused: approved
  NoMeeting --> Missed: rejected
  Expected --> Missed: due time passes, fee charged
  Expected --> LateSync: finished on time, arrived late
  LateSync --> Submitted: approved, no fee
  LateSync --> Missed: rejected
  Missed --> Reopened: opened by Admin, Pastor or Staff
  Reopened --> Late: submitted
  Reopened --> Missed: reopening ends, nothing sent
  Late --> [*]: fee stays, marked late
```

- Leaders can edit **until the deadline**. After that the report is locked.
- After the deadline the report is **closed** and the fee is charged. The leader cannot send it unless it is reopened.
- **Reopening:** Admin, Pastor or Staff can reopen it for one unit, several chosen units, or everyone under a unit such as a whole group. They set when it closes again.
- A report sent after reopening is marked **Late** permanently. The fee still applies, and it is not charged a second time.
- If the Pastor waives the fee, the report **still shows as Late**.
- "No meeting" applies to cell and fellowship meetings, not services.

### Offering

The leader picks the receiving staff member from a list. The report counts as submitted straight away, and the offering shows **Pending** until that person confirms it or disputes the amount with a note. A zero offering needs no recipient.

## 7. Taking attendance

One screen, two modes. Switching modes keeps every mark.

**List (default)**
- Everyone starts unmarked. "Mark all present", then tap whoever is absent.
- Search appears for larger cells.

**Swipe**
- Right is present, left is absent, down returns the card to the back of the deck.
- Undo, plus visible Absent / Later / Present buttons. Arrow keys on a laptop.
- When only skipped people remain, the deck goes round again.

**Both**
- "Add person" opens a short form: member, visitor or first timer.
- Nobody can be left unmarked at submission.
- Review shows the familiar format, then Submit. "Share" sends the same text to WhatsApp:

```text
SUNDAY SERVICE ATTENDANCE
3rd January

Cell: Empowered Cell 2
Cell leader: Yaa Osei
No. of members in service: 3
No. of visitors: 0
No. of first timers: 0

Total attendance: 3
```

## 8. Working offline

The leader's member list, current week and staff recipient list are kept on the phone. Every mark is saved there as it is made.

```mermaid
sequenceDiagram
  participant L as Leader's phone
  participant S as Server
  L->>L: Marks saved on phone
  L->>L: Submit: queued with an ID and finish time
  Note over L: "Saved on this phone. Not sent yet"
  L->>S: Connection returns: send report
  S->>S: Same ID twice is ignored
  S-->>L: Received
  L->>S: Photo uploads separately
```

- **Three clear states:** Saved on this phone, Sending, Received. "Received" appears only after the server replies.
- **Photos** are shrunk on the phone. A slow photo does not make the report late, but the report shows "photo missing" until it arrives.
- **Two people editing:** if the leader and assistant both change a report, the second is shown the difference and chooses. Nothing is silently overwritten.
- **Late sync:** the phone's clock can be wrong or altered, so a report "finished on time" but received late goes to review instead of being trusted.
- **iPhone limit:** iPhones do not send in the background. The app sends when it is opened, so the unsent message must tell the leader to reopen it.
- Signing in and paying fees need a connection.

## 9. Reminders and deadlines

All times are Ghana time and editable.

| Submission | Reminders | Due |
|---|---|---|
| Cell/fellowship meeting | Thursday 6pm, Saturday 10am, Saturday 8pm | Saturday 11:59pm |
| Sunday service | Sunday 3pm, 9pm | Sunday 11:59pm |
| Midweek (Wednesday) | Wednesday 9pm | Wednesday 11pm |

Sunday's 9pm reminder and the exact times of the extra meeting reminders are suggestions **[Assumed]**.

- Reminders go only to units that have not submitted.
- **Channels:** in-app and push first. SMS through mNotify goes to leaders without push, and as the last reminder.
- The unit above sees who is still missing, so leaders can follow up themselves.

## 10. Fees

Fees are a ledger. Entries are added, never edited or deleted.

- **Charge:** one per missed submission, at the rate in force that day. The starting rate is **GHS 100** for every type. Each type's rate can be edited separately.
- **Fees run from launch day.**
- **Who owes:** the unit, recorded with the name of its leader at the time. A new leader sees the balance but is not named on old fees.
- **Payment:** Moolre MoMo, for one fee or the full balance.
- **Moolre's charge:** paid by the leader, added on top and shown before paying.
- **Account:** a separate Moolre account from camp payments.
- **Waiver:** Pastor only, with a reason. It clears the fee, not the Late mark.
- **New units:** a unit is only charged for deadlines whose first reminder came after its leader received a login **[Assumed]**.
- **Rejected "no meeting":** the fee is charged at rejection.
- Money is stored in pesewas as whole numbers.
- Changing a rate affects future fees only.

### Moolre payment

This follows what already works in TACC web:

1. The leader enters a MoMo number and network.
2. Moolre may ask for an SMS code first. Otherwise the prompt goes to the phone.
3. The server **asks Moolre for the status**. A callback only triggers that check and is never trusted alone.
4. The ledger is credited once, using our own unique reference.
5. An unclear answer stays "waiting" and is checked again. It is never treated as failed, so nobody pays twice.

## 11. Dashboards

**Leader:** what is due now, fee balance, recent attendance, and people to follow up.

**Higher leader:** totals for their unit, a breakdown of the units below, and who has not submitted.

**Admin, Pastor, Staff:** church totals, onsite and online, submissions, offerings awaiting confirmation, reviews and fees.

Every total shows how complete it is, for example "184 present · 41 of 52 cells submitted". A low number then can't be mistaken for low attendance.

## 12. Technical design

### On the droplet

```mermaid
graph LR
  U[Phones and laptops] --> C[Caddy: HTTPS]
  subgraph Droplet
    C --> W[Next.js: app + API]
    W --> D[(PostgreSQL)]
    J[Worker: deadlines, reminders, payments] --> D
  end
  W --> S[DigitalOcean Spaces: photos, backups]
  D --> S
  J --> N[mNotify SMS]
  J --> P[Web push]
  W --> M[Moolre]
  J --> M
```

| Part | Choice | Why |
|---|---|---|
| App and API | Next.js, TypeScript, Tailwind v4 | Same as TACC web |
| Database | PostgreSQL | Suits linked records, ledgers and reports |
| Background jobs | Separate worker, queue kept in PostgreSQL | Nothing extra to run |
| Phone storage | IndexedDB + service worker | Pattern already used in the soul winning app |
| Photos | DigitalOcean Spaces, private, short-lived links | Keeps the droplet's disk free |
| Running it | Docker Compose behind Caddy | Repeatable, automatic HTTPS |
| Store apps later | Capacitor | Wraps this same app |

Two decisions protect the store apps: leader screens run on the device rather than being built by the server for each visit, and they talk only to a versioned API (`/api/v1`).

### Main tables

| Area | Tables |
|---|---|
| Structure | `levels`, `units`, `leadership_terms` |
| People | `people`, `cell_memberships` (dated), `designations`, `visitors` |
| Access | `unit_accounts`, `user_accounts`, `roles`, `role_permissions`, `sessions`, `otp_codes` |
| Calendar | `weeks`, `service_types`, `services`, `service_units`, `online_totals` |
| Reporting | `obligations`, `submissions`, `attendance_marks`, `offerings`, `photos`, `reviews` |
| Fees | `fee_rates` (dated), `ledger_entries`, `payments` |
| System | `settings`, `notifications`, `push_subscriptions`, `audit_log` |

**`obligations` is the centre of the system.** Publishing a week creates one row for each thing each unit must submit, with its own due time and status. Reminders, dashboards and fees all read from it. A unique key on unit + event + type means the deadline job can run twice without charging twice.

**Totals stay correct over time** because each submission stores the units above it as they were that day. Moving a fellowship to another group does not move its old attendance.

### Security and privacy

- Every request is checked on the server against the person's unit and permissions.
- Passwords are hashed; SMS codes expire, work once and are rate-limited.
- Photos are private, and location data is removed from them.
- Changes to people, roles, reports and money go to an append-only audit log.
- The database is not reachable from the internet. SSH uses keys only.
- This holds personal data, including children's. The church should check its duties under Ghana's Data Protection Act, 2012 (Act 843).

### Reliability

- Nightly database backups to Spaces, plus a **test restore before launch**.
- An outside uptime check with alerts.
- One droplet means one point of failure. Leaders can keep working offline during an outage.
- **If the server was down near a deadline, fees are held for review** instead of being charged.

## 13. Design system

The supplied style is used with these phone adjustments:

- Touch targets at least 44px. Buttons may look 36–40px, but the tappable area is larger.
- Input text is 16px on phones, which stops iPhones zooming in.
- Red (`#e7000b`) is only for errors, overdue items, fees and destructive actions.
- Present is solid black with a tick; absent is outlined with a cross. Neither relies on colour.
- Bottom navigation on phones; the `#fafafa` sidebar on laptops.
- Swipes follow the finger and can be interrupted. Reduced-motion settings are respected.

**Leader app:** Home, Attendance, People, Reports, Fees.
**Admin:** Overview, Weeks & Services, Structure, People, Reviews, Offerings, Fees, Settings.

## 14. Assumptions to confirm

1. Total attendance includes visitors and first timers.
2. A unit is not charged for a deadline if its leader received a login after that deadline's first reminder.
3. On launch day the first reminder is sent once logins are out, not at the usual times.
4. Only name and contact are required to save a member.
5. Consistency is calculated automatically, with the thresholds in section 4.
6. External accounts see totals but not personal details.
7. Devices stay signed in for 90 days.
8. Extra reminder times are as listed in section 9.

### Decided on 31 December

- Watching online counts as absent.
- The fellowship leader submits the whole fellowship meeting report.
- Reports close at the deadline; admin users can reopen them. The fee and Late mark stay, and only the Pastor can waive the fee.
- Fees start on launch day at GHS 100 per missed submission.
- The leader pays Moolre's charge, into a separate account.

## 15. Phases and launch

Launch is **Saturday 2 January 2027**, two days from this draft.

### Phase 1a: Saturday 2 January

Structure and logins, members, weeks and services, attendance in both modes, offline, cell and fellowship reports, offering confirmation, in-app and SMS reminders, basic dashboards, backups. Because fees run from day one, it also includes fee charging, Pastor waivers, reopening, and reviews of "no meeting" and late-sync reports.

### Phase 1b: straight after launch

Moolre payments (in 1a if the new account is ready), push notifications, spreadsheet import, consistency. Until Moolre is live, fees show as owed and cannot be paid in the app.

### Later phases

Order to be agreed: follow-up of absent members and first timers, Foundation School, giving, wider reports, TACC web reading the structure from here, store apps.

### Launch dates

| Date | What happens |
|---|---|
| Sat 2 Jan | Launch. Week published, logins sent. Meeting reports due 11:59pm, fees on |
| Sun 3 Jan | Sunday attendance due 11:59pm, fees on |
| Wed 6 Jan | Midweek attendance due 11pm, fees on |

Logins need to go out early on Saturday so leaders have time to add members and report. Any unfair charge from a launch problem needs a Pastor waiver.

### Needed before launch

- Droplet access, and a domain pointed at it
- mNotify key and an **approved sender ID**. Approval is outside our control
- A Spaces bucket
- Names and phone numbers of the first admins, the Pastor and staff
- At least one fellowship with its cells, to test on real phones
- The separate Moolre account and its credentials

### Main risks

| Risk | Response |
|---|---|
| Two days is short for full testing | Hold 1b back. Test sign-in, offline sync, permissions and fee charging first |
| SMS sender ID not approved in time | Use the church's already approved sender ID |
| Leaders have no members entered | Make adding members the first screen after sign-in |
| Offline reports lost if a phone clears its storage | Encourage installing; keep unsent reports visible until received |
