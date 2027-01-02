# Docket: System Design

Status: draft for approval, 31 December 2026. The app is called Docket.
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
- **A cell's leader is a member of that cell** and is marked at every service and meeting like anyone else. Naming a leader puts them on the list: a member already there is used, a member of another cell moves over, and anyone else is added. Somebody who leads two cells stays a member of the first. They can't be removed or moved while they lead; after a change of leader they stay on as a member.
- A leader can create units, leaders and logins **anywhere below their own unit**, but not beside or above it.
- Units are archived, not deleted, once they have history.

### Church IDs

Every unit and every person has one short ID, given by the database. It is never typed in, never changes and is never used again for anyone else.

| What | Example |
|---|---|
| Church, PFCC, Group, Fellowship, Cell | `TACCCH00012027`, `TACCPFCC00012027`, `TACCGRP00012027`, `TACCFEL00032027`, `TACCCELL00122027` |
| Any person | `TACCP02142027` |

- The parts are the church's abbreviation, the kind, a number, and the year the ID was given, with no dashes. The number carries on from year to year and gets longer when needed, so IDs can't run out. Admins can change the abbreviation for new IDs.
- An ID says what something is, not where it sits, so moving a cell or a member keeps it. A new level gets its own prefix from its name.
- **One person, one ID:** a visitor who joins, a member who leads, and somebody who leaves and comes back all keep the same ID. The same name with the same phone number is taken to be the same person. Earlier names and numbers stay known.
- Two members on the list at once always have different IDs, even if they share a phone.
- Known gap: someone entered with a different spelling **and** never matched before gets a second ID. Joining two records into one is not built yet.
- People can be searched by ID. A person added offline gets theirs when the phone next connects.

**Starting data:** the 2 PFCCs, Children's Church, 5 groups and 29 fellowships in TACC web can be imported once. After that they are ordinary editable records. Cells are created by the leaders above them.

## 3. People and access

### Two kinds of account

| | Unit account | Personal account |
|---|---|---|
| For | Any unit with a leader | Admin, Pastor, Staff, External |
| Belongs to | The unit, so it survives a change of leader | The person |
| Sign in | Unit username + password, then SMS code | Own username + password, then a passkey, or an SMS code if they have none |

### Unit sign-in

1. Enter the unit's username and password.
2. Choose who you are. Only part of each phone number is shown. The unit's password shows its leader; an assistant's shows only them.
3. Enter the code sent to that person's phone.

This keeps the shared login you asked for, while every action still records **which person** did it.

- The device stays signed in for 90 days after its last use.
- Someone who leads several units gets a switcher and does not sign in again.
- **Changing a leader** ends the old term, starts the new one, signs out the old leader's devices and requires a new password, in one step. Reports and fees stay with the unit. One tick keeps the old leader as an assistant, with a password of their own.
- **Each assistant has a password of their own**, used with the unit's username and sent to them by SMS. It is for the first sign-in only: Docket then asks them to choose one. Changing the leader or resetting the unit's password doesn't touch it. Assistants from before this still use the unit's password until they are sent one.
- **One number everywhere.** Changing somebody's number on their member record, a unit's page or in Accounts changes it in all the others, and sign-in codes follow. A leader's can be changed only by somebody above every unit they lead, or by themselves; an assistant's by their leader, somebody above, or themselves. They are signed out and keep their password. An office account's number changes only for those who manage accounts. Two different leaders can't share a number.
- **Leaders and assistants are picked from the members list**, so nobody is added twice. Somebody who isn't a member yet can still be typed in.
- **Starting a new cell** can begin from a member's page. They move to the new cell and lead it. If they already lead their cell, they stay a member there and lead both.

### Office sign-in

- **Everyone in the office has a username**, made from their first and last name (Pastor Ama Mensah is `amamensah`). It can be changed in Accounts. Their phone number is only for the code. No username can belong to both a person and a unit.
- **An office sign-in ends after 7 days**, however often it is used. These accounts reach the whole church.
- **A passkey (fingerprint, face or screen lock) takes the place of the SMS code.** Anyone in the office can add one in their profile. Those who can change accounts or waive fees are asked to, and asked again a week after "Not now".
- **Once an account has a passkey, SMS codes no longer open it.** Otherwise a stolen SIM would get round the passkey.
- Adding or removing one needs a sign-in from the last 15 minutes, or the password.
- **Lost device:** someone who manages accounts can remove the passkeys of another account, which signs it out. Only somebody who can waive fees can do that for the Pastor. If nobody can, `npm run passkey:remove` on the server does it. Two devices each is the best protection.

### First sign-in

**On a phone or tablet, Docket is used from the Home Screen.** Straight after the code, a page shows how to add it, with the steps for that phone, and nothing else opens until Docket is opened from there. Where the browser allows it, one button does it. Inside another app's browser (Facebook, for example) it shows how to open Safari or Chrome first. Computers are not asked.

- It comes before the new password because an iPhone may ask for a second sign-in inside the Home Screen app.
- There is no way past. A computer always works for somebody whose phone can't do it.
- **Notifications are needed too.** Once Docket is opened from the Home Screen, it asks for them and nothing else opens until they are on. If they are blocked, it shows how to turn them on in the phone's settings. A phone that can't show notifications at all is let in.

A leader's first sign-in goes: welcome, **new password (required)**, list or swipe for attendance, add the first few people, all set. The last two choices can be skipped. The new password is already enforced by the server: nothing else opens until it is chosen. After a login is reset, steps already done are skipped. The last screen shows the person's ID and their unit's ID. If they came from a reminder link, the button opens that report.

### Roles

Roles are editable sets of permissions. These are the starting ones:

| Permission | Admin | Pastor | Staff | External | Support | Unit leader |
|---|---|---|---|---|---|---|
| View everything | Yes | Yes | Yes | Yes | Yes | Own unit and below |
| See offerings and fees | Yes | Yes | Yes | Yes | No | Own unit and below |
| See the support pages (users and logs) | No | No | No | No | Yes | No |
| Manage units, leaders and members | Yes | Yes | Yes | No | No | Own unit and below |
| Publish weeks and services | Yes | Yes | Yes | No | No | No |
| Enter online totals | Yes | Yes | Yes | No | No | No |
| Review "no meeting" and late-sync cases | Yes | Yes | Yes | No | No | No |
| Reopen a closed report for a unit | Yes | Yes | Yes | No | No | No |
| Make a unit's reports optional | Yes | Yes | Yes | No | No | No |
| Edit fee rates, deadlines and roles | Yes | Yes | Yes | No | No | No |
| Receive and confirm offerings | Named recipient | No | Named recipient | No | No | No |
| **Waive a fee** | No | **Yes** | No | No | No | No |

Because admins and staff can edit roles, one safeguard is fixed: **only someone who already holds the waive permission can grant it**. Otherwise anyone could give it to themselves.

**Every office account looks after the whole church or only some units.** The Admin chooses when adding the person, and has to choose: leaving it out is refused. Someone limited to some units sees and changes only those units and what is under them, and is told only about those. Whatever their role says, they never get the powers that reach everyone: weeks, online totals, settings, accounts and support.

**Support** helps people use the app. It has its own pages: who can sign in and when they last did, who has Docket on their phone, whose alerts are on, and a log of sign-ins, reports, changes and texts. The log never holds a password or a code, and shows only part of a phone number. Support can send a first login again, but cannot reset one that is in use. The server removes amounts from everything it sends to an account without the money permission. The Users page shows the phone each person signed in on last, what they used before, and whether *that* phone has Docket and alerts.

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
| Foundation School status | Completed, In Progress, Not started. Can be added later, and is reminded about until somebody chooses |
| Consistency | Green, Yellow, Red. Calculated, see below |

- New members are **active immediately**.
- Adding someone while taking attendance asks only for name and number (and the cell, if there are several). From the next day the cell leader is reminded, by notice between 9am and 8pm, at most once a week per cell, until residence, school or work, birthday, date joined and foundation school are filled in.
- Only name and contact block saving; other fields show as "details to complete" **[Assumed]**. Admins can change which are required.
- A matching phone number shows a warning with the existing person. It does not block, because families share phones.
- The template can be filled in and imported, with a preview of errors before anything is saved.

**Consistency** is calculated from the last 8 services the member was expected at: Green 75% or more, Yellow 40–74%, Red below 40% **[Assumed]**. The thresholds are editable. It appears as a word with a filled, half-filled or empty dot, so it never relies on colour.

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
- **Every service in a week has its own name.** A second Sunday service is offered as "Sunday service 2". A week with two of the same name can't be published.
- Each service on the week page shows who it is for.
- **Fees can be turned off for a week,** when it is created or later on its page, by anyone who manages weeks. A missed report is still Missed or Late, but nobody is charged. It never touches fees already charged: only the Pastor can waive those. Turning fees back on counts for deadlines still to come. A new week starts with fees on.
- **Online:** staff enter one overall total. It is shown separately from onsite, since the same person could be in both.
- **Watching online counts as absent** in the cell's attendance, because cells report onsite services. The exception is a unit whose reports are optional, such as Online Fellowship: its leader can mark people as online.
- The church's online total and those marked online in reports are never added up, since the total may already count them. The church sees its own total once it is entered; a unit sees those marked in its reports.
- If someone attends a different service from their cell's, the leader can still mark them present and pick which one.

**So a forgotten week does not stop everyone:** the next week is drafted automatically from the last one, and admins are reminded until it is published.

**Removing a week.** Anyone who can publish weeks can do this, and the page offers the one that applies:

- **Delete**, when nobody has sent a report, no fee was charged and no online total was entered. It is gone for good, and a deleted draft is not made again by itself.
- **Archive**, in every other case. Reports and fees stay, and the office can still look back at them in the Overview. Reports not sent and not yet due are withdrawn. Its dates are free for a new week. It can be brought back while no other week has those dates.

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
  Expected --> Skipped: due time passes, optional unit, no fee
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
- A unit's page lists its members, and a unit with cells under it lists everyone in them with their cell. Only those who may see contacts see it.
- **Optional reports:** the office can say that a unit, and everything under it, doesn't have to report (Online Fellowship, for example). It can be turned on or off for any unit at any time, on the unit's page or in Settings.
  - They can still send reports until the deadline, and these count in the totals. They get no reminders and no fees, and never show as missing. "No meeting" needs no approval.
  - Turning it on covers reports that are still open. Fees already charged stay, as only the Pastor can waive them.
  - Turning it off starts with the next report whose reminders haven't begun, so nobody is charged by surprise.
  - Leaders can't change it, for themselves or for units under them.
  - Their attendance has a third answer, **Online**. Someone marked online is not absent, and is shown apart from those who were present. Anyone not marked is still absent.
- "No meeting" applies to cell and fellowship meetings, not services.

### Offering

The leader picks the receiving staff member from a list: the office accounts that look after their part of the church and may receive offerings. A role that can waive fees (pastors) or see the support pages can never receive offerings, so those accounts are never on the list. The report counts as submitted straight away, and the offering shows **Pending** until that person confirms it or disputes the amount with a note. A zero offering needs no recipient.

## 7. Taking attendance

One screen, two modes. Switching modes keeps every mark.

**List (default)**
- Tap whoever is present, or "Everyone is present" and then tap whoever is not. Anyone not tapped counts as absent; the foot of the screen says how many.
- Search appears for larger cells.
- On an optional report each person also has an Online button.

**Swipe**
- Right is present, left is absent. Undo brings the last card back.
- Visible Absent and Present buttons. Arrow keys on a laptop.
- On an optional report there is an Online button between them, and the up arrow.

**Both**
- "Add person" opens a short form: first timer, visitor or member.
- "Check and send" lists every absent person by name before anything is sent.
- Once sent, "Share to WhatsApp" sends the familiar text:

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
- **Photos** become WebP on the phone, at most 1600 pixels and about 300 KB, before they are sent. The server takes at most 5 MB and keeps WebP. A slow photo does not make the report late, but the report shows "photo missing" until it arrives.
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
- **Channels:** in the app, and as a phone alert. SMS through Moolre (mNotify until Moolre approves the sender ID) is only for sign-in codes and login details.
- On a phone, alerts must be on before Docket opens (see First sign-in). On a computer it asks once, on Home; the choice stays in My profile.
- A reminder for something due today offers one more, at the last full hour at least an hour before the deadline (10pm for the usual deadlines). It is not sent if the report has gone in.
- Each notice rings a phone once, within a minute of being made. Nothing older than an hour is sent after an outage.
- Reminders say what is due and by when. They do not mention the fee: the aim is keeping to time.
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
  J --> N[Moolre SMS]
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
| System | `settings`, `notifications`, `push_subscriptions`, `push_later`, `audit_log` |

**`obligations` is the centre of the system.** Publishing a week creates one row for each thing each unit must submit, with its own due time and status. Reminders, dashboards and fees all read from it. A unique key on unit + event + type means the deadline job can run twice without charging twice.

**Totals stay correct over time** because each submission stores the units above it as they were that day. Moving a fellowship to another group does not move its old attendance.

### Security and privacy

- Every request is checked on the server against the person's unit and permissions.
- Passwords are hashed; SMS codes expire, work once and are rate-limited. Passkeys work only on the church's own address, so a copied page can't use them.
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

The look approved on 1 January 2027. The tokens are in `src/app/globals.css`. In short:

- Light only for now: white cards on a soft grey page, orange (`#ff5406`) for the main action, and pale colours to tell the numbers apart. No gradients anywhere.
- Yellow means due or late. Dark red means a mistake, an absence or a fee.
- Docket's logo is on every page. The church's name is written out; its logo is not used.
- The picture for big moments and empty screens is a small pile of A4 report sheets, dealt one by one.
- Labels are pale pills with a solid round icon, so the meaning never rests on colour alone.
- Short, plain English on every screen.
- Main buttons are 48px or more; every touch target is at least 44px. Input text is 16px, which stops iPhones zooming in.
- Present is a filled tick; not present is an empty ring. Neither relies on colour alone.
- A floating round bar on phones; a sidebar on laptops.
- Swipes follow the finger and can be interrupted. Reduced-motion settings are respected.

### Time savers

- A reminder opens the report that is due, even if they have to sign in first.
- Leaders stay signed in while they use the app. The 90 days start again at each visit.
- "Given to" starts with the person who received the last offering.
- A leader who missed a deadline can ask the office to reopen the report with one tap.
- On the attendance list, only people who are present need a tap. Everyone else is listed by name as absent before anything is sent.

**Leader app:** Home, People, Fees, and Units and Overview for those with units below them.
**Admin:** Overview, Weeks, Reports (one page for each kind of unit that meets), Attendance (Overview, Services), People, Units, Offerings, Fees, Reviews, Accounts, History, Settings.

**Overview:** the boxes at the top (at church, online, first timers, reports in) are for the latest service, and appear at its second reminder, or at its deadline if it has only one. Before that they would only show zeros. "Reports in" gives each unit one line for every kind of report; a service joins once it has started.

Attendance averages services and never adds them up, because the same people come to more than one. The church's own online total is shown apart.

## 14. Assumptions to confirm

1. Total attendance includes visitors and first timers.
2. A unit is not charged for a deadline if its leader received a login after that deadline's first reminder.
3. On launch day the first reminder is sent once logins are out, not at the usual times.
4. Only name and contact are required to save a member.
5. Consistency is calculated automatically, with the thresholds in section 4.
6. External accounts see totals but not personal details.
7. Leaders' devices stay signed in for 90 days, office ones for 7.
8. Extra reminder times are as listed in section 9.

### Decided on 31 December

- Watching online counts as absent, except in units whose reports are optional (changed on 2 January).
- The fellowship leader submits the whole fellowship meeting report.
- Reports close at the deadline; admin users can reopen them. The fee and Late mark stay, and only the Pastor can waive the fee.
- Fees start on launch day at GHS 100 per missed submission.
- The leader pays Moolre's charge, into a separate account.

## 15. Phases and launch

Launch is **Saturday 2 January 2027**, two days from this draft.

### Phase 1a: Saturday 2 January

Structure and logins, members, weeks and services, attendance in both modes, offline, cell and fellowship reports, offering confirmation, in-app and phone reminders, basic dashboards, backups. Because fees run from day one, it also includes fee charging, Pastor waivers, reopening, and reviews of "no meeting" and late-sync reports.

### Phase 1b: straight after launch

Moolre payments (in 1a if the new account is ready), spreadsheet import, consistency. Until Moolre is live, fees show as owed and cannot be paid in the app.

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
- Moolre SMS key (separate from the payment key) and an **approved sender ID**. Approval is outside our control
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
