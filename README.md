# ClearDay

Personal calendar and multi-year vacation planner built with **Angular 22** (Signals, `OnPush`, PWA) and **Firebase** (Google Sign-In, Cloud Firestore, Firebase Hosting).

**Live:** [clearday-pt.web.app](https://clearday-pt.web.app)

---

## Features

### Calendar
- **Month, Hourly Week & Agenda views:** The Week view provides a 24-hour time grid (auto-scrolled to the workday), a sticky `All day` strip, proportional event blocks, automatic side-by-side overlap layout, a live current-time line, and click-to-create on any hour slot.
- **Recurring & overnight events:** Supports `daily`, `weekly`, `monthly` (with end-of-month clamping for days 29–31), and `yearly` recurrence with optional end dates, plus overnight event splitting across midnight.
- **Schedule conflict warnings:** Non-blocking overlap detection across single and recurring instances while editing.
- **Custom calendars & search:** Rename, recolor, reorder (drag-and-drop), toggle visibility, and search events with live match counts.

### Vacation Planner
- **Multi-year planning:** Independent vacation and office closure allowances per year (10-year window) with a stable 12-month wall calendar as the primary workspace.
- **Portugal holidays built in:** Automatic national holidays (including Easter-derived dates) plus optional Carnival Tuesday and municipal holidays (Lisbon, Porto, Braga, Coimbra, Aveiro, Faro, Setúbal, Funchal).
- **Fast scheduling:** Hold `Shift` to select date ranges, apply one-click long-weekend bridge ideas, annotate individual days, review grouped consecutive time-off stretches, and approve individually, by stretch, or all at once.
- **Two-way calendar sync:** Approved vacation days and office closures appear automatically as all-day items in the main calendar.

### Sync, Portability & UI
- **Private Firebase sync:** Real-time Firestore synchronization under `/users/{uid}/...` with Google Sign-In, automatic first-login migration from local storage, and an offline local-only fallback.
- **Portable data:** Export to `.ics` (iCalendar) for Google/Apple/Outlook calendars, or download and restore `.json` backups anytime.
- **Clear Glass interface:** `light-dark()` theming (`System`, `Light`, `Dark`) with zero-FOUC `<meta name="color-scheme">` switching, native light-dismiss `<dialog>` modals, and responsive mobile support.

---

## Keyboard Shortcuts

| Key | Action (Calendar view) |
| --- | --- |
| `N` | Create a new event |
| `T` | Jump to today |
| `1` / `2` / `3` | Switch between Month, Week, and Agenda views |
| `Shift + Click` | Select a weekday range in the Vacation Planner |

---

## Project Structure

```text
src/
├── environments/                 # Firebase client configuration
├── index.html                    # FOUC-free color-scheme bootstrap & fonts
├── styles.css                    # Global reset & base typography
└── app/
    ├── app.ts / app.html / app.css
    ├── core/
    │   ├── models/               # Domain types, defaults & data normalizers
    │   ├── services/
    │   │   ├── firebase.service.ts
    │   │   └── planner-store.service.ts
    │   └── utils/                # Dates, holidays, recurrence, week layout, exports, dialogs
    └── components/
        ├── auth-gate/            # Google Sign-In & local device entry
        ├── calendar-view/        # Month, Teams-style hourly Week & Agenda views
        ├── vacation-planner/     # 12-month planner, allowance ledger & bridges
        ├── event-dialog/         # Create/edit events with conflict checks
        ├── category-dialog/      # Manage & reorder calendars
        ├── settings-dialog/      # Theme, extra holidays, export/backup & account
        └── confirm-dialog/       # In-app confirmation modal
firestore.rules                   # Strict owner-only Firestore Security Rules
firebase.json                     # Hosting, security headers & Auth provider config
```

---

## Firestore Data Model

All user data is strictly isolated per authenticated owner (`request.auth.uid == userId`) in [firestore.rules](firestore.rules), with default-deny on every other path:

- `users/{uid}/settings/app` — Planning year, per-year allowances, custom categories, visibility, theme, and extra Portugal holidays.
- `users/{uid}/events/{eventId}` — Individual calendar events (with immutable `createdAt`).
- `users/{uid}/plannedDays/{YYYY-MM-DD}` — Scheduled vacation and office closure days with approval status and optional notes.

---

## Development

Requires **Node.js 22+** and **npm**.

```bash
npm install
cp .env.example .env   # Optional: add Firebase web config for cloud sync (runs in local mode without .env)
npm start              # Dev server at http://localhost:4200
```

### Tests & Production Build

```bash
npm test           # Run Vitest unit suite
npm run build      # Production build (dist/clearday/browser)
```

### Deploy to Firebase

```bash
npm run deploy     # Build + deploy Hosting, Firestore rules, and Auth config
```

---

## License

[MIT](LICENSE)
