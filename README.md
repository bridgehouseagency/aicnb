# AIAC-NB Administration Platform

Internal web application for **AIAC-NB — Association Initiatives Afro-Canadiennes du Nouveau-Brunswick** to run day-to-day administration: funding applications, funders, projects, community programs, task assignment, finance and leadership reporting.

Every staff member has their own login. What they see depends on their role, and the CEO can see everyone's work.

**Bilingual / Bilingue.** The whole interface is available in French (the default) and English. Each person switches with the **FR | EN** button at the top of the page. Their choice is saved to their account, so it follows them to any device. Dates and amounts use Canadian French or English formats (e.g. `17 047,50 $` / `$17,047.50`). Notifications and activity-log entries appear in each reader's own language. The CEO can change the organization's default language in **Settings**.

To correct or improve a French translation, edit `public/js/i18n-fr.js`. Each line maps the English text to its French version: change only the right-hand side. Records you enter (project names, notes and so on) are shown exactly as typed. Default budget categories are stored in English and displayed in French.

## What's inside

| Section | What it does |
|---|---|
| **Dashboard** | A home page for each role: my tasks, my applications with countdowns, upcoming deadlines, expenses waiting for approval (CEO), fiscal-year totals and recent team activity. |
| **Deadlines** | One countdown list of everything with a date: application deadlines, funder reports, tasks, bills due and project end dates. |
| **Applications** | Each funding application moves through *Prospect → Drafting → Internal review → Submitted → Under funder review → Approved/Declined*. Tabs: Upcoming, In progress, Submitted, Finished. You can filter or group by funder. Each application has a days-left countdown, a standard checklist with a progress bar, related tasks and comments. An approved application becomes a project in one click. |
| **Preparing an application in Word** | Each application has a **Documents** area. *New from Word template* creates a ready-to-fill Word file (cover page with the funder, amount and deadline, then the 10 usual sections with guidance, in French or English). People click **Edit** to download it, which shows the others "Fatou is editing" so nobody works on an old copy, write in Word, then **Upload new version**. Every version is kept with who uploaded it and what changed. Other files (budget, letters of support) and OneDrive/SharePoint links, for live co-editing in Microsoft 365, can be added too. Projects have the same Documents area for work plans, contracts and reports. |
| **Executive Director review** | When the documents are ready, the writer clicks **Send to Executive Director for review**. The ED sees it on their dashboard, reads or edits the documents (uploading their version, or using Word comments and track changes), then **Approves for submission** or **Requests changes** with a message. The writer is notified, and the decision shows on the application. Marking an application as submitted without approval asks for confirmation. After submission, a **follow-up date** with the funder appears in Deadlines. |
| **Funders** | Every funder, with totals requested, awarded and actually received, plus their applications, projects and payments. |
| **Projects** | Upcoming, current, on-hold and completed projects. Each has a budget by category compared with actual spending, deadlines for reports owed to the funder, tasks, linked programs, transactions and comments. |
| **Community programs** | The services we deliver. Staff log each session with attendance, first-time participants, volunteers and volunteer hours, so the reach numbers for funder reports are always ready. |
| **Tasks** | A board with the columns *To do → In progress → Blocked → Submitted for review → Done*. Managers assign tasks. Assignees move their work and submit it. Only a manager marks it done. Everyone involved gets comments and notifications. |
| **Expenses & income** | Vendor bills and contractor receipts, with photo or PDF upload. HST is calculated automatically (15%). Expenses go to the CEO for approval before they can be paid, and approved records are locked. Funding installments are recorded as expected or received. Exports to CSV. |
| **Vendors & contractors** | Who we pay, with totals. Contractors are tracked for year-end T4A slips. |
| **Reports** (CEO and board) | Funding by funder (requested, awarded, received, success rate), budget against actual by project, expenses by category and month, HST summary with an estimated rebate, contractor payments with a T4A flag, community reach, team performance. Covers any period or fiscal year. Exports to CSV and prints to PDF. |
| **Team overview** (CEO) | Each person's open, overdue and completed tasks, their applications and their recent entries. Click a person to see all of their work. |
| **Activity log** (CEO) | A permanent record of who created, changed, approved or deleted what, and when. |
| **User accounts & Settings** (CEO) | Create logins, reset passwords and deactivate departed staff. Set the fiscal-year start, tax rates and budget categories. |

## Roles

| Role | Access |
|---|---|
| CEO / Executive Director | Everything. Approves expenses. Sees reports, the team overview and the activity log. Manages accounts and settings. |
| Administrator | Data entry in all operational sections, including finance. No leadership reports, and cannot approve expenses. |
| Finance Officer | Expenses, income, receipts, vendors and budgets. Sees their own tasks and applications. |
| Project Manager | Projects, programs, funders and applications. Creates and assigns tasks and reviews submitted work. |
| Intern / Volunteer | Only the applications, funder reports and tasks assigned to them. Can update status, checklists and comments, and log program attendance. |
| Board Member | Read-only access to the dashboard, funding, projects and programs, plus leadership reports. |

The server enforces every rule, not just the screen, and automated tests cover them.

## Running it

Requires **Node.js 22.13 or newer**. Nothing else is needed: the database is SQLite, which is built into Node.

```bash
npm install
```

```bash
npm start
```

Open http://localhost:3000. On first start it creates a CEO account (`ceo@aiacnb.ca` / `ChangeMe123`) and asks you to change the password at first sign-in. To set these yourself, use `AICNB_CEO_EMAIL`, `AICNB_CEO_PASSWORD` and `AICNB_CEO_NAME`.

### Try it with sample data

On a fresh database, **before** the first `npm start`:

```bash
npm run seed:demo
```

```bash
npm start
```

Then sign in as `ceo@`, `admin@`, `finance@`, `pm@`, `intern@`, `intern2@` or `board@aiacnb.ca` (password `Demo2026`) to see each role. To start over, delete `data/aicnb.db`.

### Tests

```bash
npm test
```

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `AICNB_DB` | `data/aicnb.db` | SQLite database file |
| `AICNB_UPLOADS` | `uploads/` | Folder for receipt files |
| `AICNB_BACKUPS` | `data/backups/` | Folder for automatic daily database copies |
| `AICNB_BACKUP_KEEP` | `30` | How many daily copies to keep |
| `TRUST_PROXY` | `loopback` | Set to `1` when running behind a reverse proxy such as Caddy |

## Putting it online

See **[DEPLOY.md](DEPLOY.md)** for the step-by-step guide. In short:

- A small Ubuntu server in a Canadian data centre (DigitalOcean Toronto or AWS Lightsail Montreal) runs the app with Docker behind Caddy, which handles HTTPS automatically. The setup is a single script: `sudo bash deploy/install.sh`.
- The database is backed up automatically every day, and the CEO can download a full backup (database and receipts) from **Settings → Backups**. `deploy/restore.sh` restores one.
- To install updates, run `sudo bash deploy/update.sh`.
- The health check for uptime monitors is at `/healthz`.

## Project layout

```
server/
  index.js        start-up and first CEO account
  app.js          auth, users, dashboard, deadlines, reports, team, receipts, comments, ED review
  documents.js    documents with versions and "I'm editing" markers
  docx.js         Word (.docx) file builder, no dependencies
  proposal-template.js  the standard application outline (fr/en)
  resources.js    tables, field rules, role permissions and workflows (generic CRUD)
  auth.js         roles, sessions, password rules, login throttling
  db.js           SQLite schema and default settings
  events.js       notifications and the activity log
  seed-demo.js    sample data
public/
  index.html, styles.css
  js/i18n-fr.js         French translations (English text → French)
  js/core.js            helpers, translation, router, layout, forms
  js/documents.js       Documents panel and Executive Director review
  js/pages-work.js      dashboard, deadlines, applications, funders, projects, programs, tasks
  js/pages-finance.js   expenses, income, vendors
  js/pages-admin.js     reports, team, activity, users, settings, profile
test/api.test.js        permission and workflow tests
test/documents.test.js  documents, versions, review and follow-ups
```

## Ideas for next steps

- Email reminders, such as 7 days and 1 day before a deadline and when a task is assigned.
- Microsoft 365 sign-in, to open documents directly in Word Online without downloading.
- Participant and volunteer registry with consent, for richer demographic reporting.
- Membership and donation tracking with tax receipts, if AIAC-NB becomes a registered charity.
