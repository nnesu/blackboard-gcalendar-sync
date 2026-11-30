# Blackboard Deadlines to Google Calendar & Google Tasks Sync

Zero-infrastructure **Google Apps Script** scripts that automatically sync your Blackboard assignments and due dates from a private `.ics` calendar feed into **Google Calendar** (`Code.gs`) or **Google Tasks** (`Tasks.gs`) every **1 hour** — eliminating the 12–24 hour refresh delay of native Google Calendar `.ics` subscriptions.

## Which Script Should You Use?
| File | Syncs To | Best For |
| :--- | :--- | :--- |
| [`Code.gs`](./Code.gs) | **Google Calendar Events** (`Blackboard Deadlines` calendar) | 30-minute timed calendar blocks ending at the exact due time, with Google Calendar notifications. |
| [`Tasks.gs`](./Tasks.gs) | **Google Tasks** (`Blackboard Deadlines` task list) | Checking off assignments, Google Calendar's Tasks view, and third-party apps that sync with Google Tasks. |

*(Both scripts use distinct names internally, so you can even paste both into the same Apps Script project if you want both.)*

## Shared Features
* **Runs in Google's cloud:** Powered by Google Apps Script (`script.google.com`) — no servers, API keys, or OAuth JSON files required.
* **Hourly automatic updates:** Uses a native time-driven trigger (`1` hour by default) well within Google's free daily quotas.
* **Deadlines only:** Skips Blackboard class schedule sessions (`_blackboard.data.calendar.CalendarEntry-`) so only assignments, quizzes, and discussion deadlines sync.
* **Safe cancellations:** Prefixes removed upcoming items with `[Canceled] ` instead of deleting them (and restores the title if they reappear).
* **Broken-feed protection:** Aborts without modifying anything if Blackboard returns a non-200 HTTP status or an invalid calendar payload.

---

## Step 1: Get Your Blackboard `.ics` Calendar URL
Open Blackboard in a **desktop web browser** (the export link is not shown in the mobile app):

* **Blackboard Ultra:**
  1. Click **Calendar** in the main left-hand **global** navigation sidebar (do *not* open a specific course).
  2. Click the **Calendar Settings** gear icon in the top-right corner.
  3. Click the **three dots (`...`)** in the settings panel → **Share Calendar**.
  4. Copy the `.ics` URL shown.
* **Blackboard Original:**
  1. Go to **Tools** → **Calendar** (or click the Calendar icon in the global menu).
  2. Scroll to the bottom of the left sidebar and click **Get External Calendar Link**.

> **Important:** Treat your `.ics` URL like a password — anyone with the link can view your calendar feed. **Never commit your real `.ics` URL to a public GitHub repository.**

---

## Option A: Google Calendar Setup (`Code.gs`)

1. Open [Google Apps Script](https://script.google.com) → **New project** → rename it to **`Blackboard Deadlines Sync`**.
2. Paste the contents of [`Code.gs`](./Code.gs) into the editor.
3. Replace the placeholder URL at the top of `Code.gs`:
   ```javascript
   BLACKBOARD_ICS_URL: '[INSERT YOUR BLACKBOARD ICS URL HERE]',
   ```
   *(Optional)* Update `DEFAULT_TIMEZONE` if you are not in `Asia/Manila`.
4. Press **Ctrl + S** (or **Cmd + S**) to save.
5. Click **Project Settings** (gear icon) and verify **Time zone** matches your local timezone (e.g., `Asia/Manila`).
6. Return to **Editor (`< >`)**, select **`syncBlackboardToGoogleCalendar`** in the top dropdown, and click **Run**.
   * On the permission prompt: **Review permissions** → choose your account → **Advanced** → **Go to Blackboard Deadlines Sync (unsafe)** → **Allow**.
7. Select **`setupTrigger`** in the top dropdown and click **Run** once to enable automatic **hourly** syncing.
8. In [Google Calendar](https://calendar.google.com), hover over **`Blackboard Deadlines`** → **`⋮`** → **Settings and sharing** → **Event notifications** to set your preferred alerts.
   * *Note:* Point-in-time deadlines (e.g., `11:59 PM`) are stored as 30-minute blocks ending at the due time (`11:29 PM – 11:59 PM`).

---

## Option B: Google Tasks Setup (`Tasks.gs`)

1. Open [Google Apps Script](https://script.google.com) → **New project** → rename it to **`Blackboard Deadlines Sync`**.
2. **Enable the Google Tasks service (1 click):**
   * In the left sidebar under **Services**, click **`+`**.
   * Select **Tasks API** → click **Add**.
3. Paste the contents of [`Tasks.gs`](./Tasks.gs) into the editor.
4. Replace the placeholder URL at the top of `Tasks.gs`:
   ```javascript
   BLACKBOARD_ICS_URL: '[INSERT YOUR BLACKBOARD ICS URL HERE]',
   ```
   * *(Optional)* If your task app only syncs your primary **`My Tasks`** list instead of secondary lists, set:
     ```javascript
     TASK_LIST_ID: '@default',
     ```
   * *(Optional)* Update `DEFAULT_TIMEZONE` if you are not in `Asia/Manila`.
5. Press **Ctrl + S** (or **Cmd + S**) to save.
6. Click **Project Settings** (gear icon) and verify **Time zone** matches your local timezone (e.g., `Asia/Manila`).
7. Return to **Editor (`< >`)**, select **`syncBlackboardToGoogleTasks`** in the top dropdown, and click **Run**.
   * Complete the permission prompt (**Advanced** → **Go to Blackboard Deadlines Sync (unsafe)** → **Allow**).
8. Select **`setupTasksTrigger`** in the top dropdown and click **Run** once to enable automatic **hourly** syncing.

### Google Tasks API Notes
* **Due time display:** Google's public Tasks API discards time-of-day on the `due` field and stores date-only (`YYYY-MM-DD`). To preserve exact deadlines, `Tasks.gs` appends the due time to the task title (e.g., `Lab Report (11:59 PM)`) and puts the full timestamp in the task notes (`Due: Dec 31, 2026 at 11:59 PM (Asia/Manila)`). Set `INCLUDE_DUE_TIME_IN_TITLE: false` if you only want the time in notes.
* **Completed tasks stay checked off:** Once you mark a task completed in Google Tasks or your task app, subsequent hourly syncs skip it so completed assignments are never unchecked or recreated.

---

## Configuration Reference

### `CONFIG` in `Code.gs`
| Option | Default | Description |
| :--- | :--- | :--- |
| `BLACKBOARD_ICS_URL` | `'[INSERT YOUR BLACKBOARD ICS URL HERE]'` | Your private Blackboard `.ics` feed URL. |
| `GOOGLE_CALENDAR_ID` | `''` | Optional Calendar ID (`...@group.calendar.google.com`). Blank auto-creates `CALENDAR_NAME`. |
| `CALENDAR_NAME` | `'Blackboard Deadlines'` | Secondary Google Calendar name to find or create. |
| `DEFAULT_TIMEZONE` | `'Asia/Manila'` | Fallback IANA timezone for floating timestamps and new calendars. |
| `SYNC_LOOKBACK_DAYS` | `30` | Syncs deadlines ending within the last `N` days. |
| `QUERY_LOOKBACK_BUFFER_DAYS` | `14` | Extra lookback buffer when querying Google Calendar for moved due dates. |
| `SYNC_LOOKAHEAD_DAYS` | `365` | Maximum days ahead to sync. |
| `ZERO_DURATION_BLOCK_MINUTES` | `30` | Duration (minutes) for point-in-time deadlines, ending at the due time. |
| `EXCLUDE_UID_PREFIXES` | `['_blackboard.data.calendar.CalendarEntry-']` | UID prefixes to skip (class sessions). Set to `[]` to sync everything. |
| `CANCELED_PREFIX` | `'[Canceled] '` | Prefix added if an upcoming synced item disappears from the feed. |
| `TAG_KEY` | `'bb_uid'` | Hidden event tag key used for idempotent matching. |
| `TRIGGER_INTERVAL_HOURS` | `1` | Trigger interval in hours (`1`, `2`, `4`, `6`, `8`, or `12`). |
| `WRITE_DELAY_MS` | `200` | Delay (ms) between Calendar write calls. |

### `TASKS_CONFIG` in `Tasks.gs`
| Option | Default | Description |
| :--- | :--- | :--- |
| `BLACKBOARD_ICS_URL` | `'[INSERT YOUR BLACKBOARD ICS URL HERE]'` | Your private Blackboard `.ics` feed URL. |
| `TASK_LIST_ID` | `''` | Optional Task List ID (use `'@default'` for primary `My Tasks`, or leave blank to auto-create `TASK_LIST_NAME`). |
| `TASK_LIST_NAME` | `'Blackboard Deadlines'` | Google Tasks list name to find or create when `TASK_LIST_ID` is blank. |
| `DEFAULT_TIMEZONE` | `'Asia/Manila'` | IANA timezone used for due dates and due times. |
| `SYNC_LOOKBACK_DAYS` | `30` | Syncs deadlines within the last `N` days. |
| `SYNC_LOOKAHEAD_DAYS` | `365` | Maximum days ahead to sync. |
| `INCLUDE_DUE_TIME_IN_TITLE` | `true` | Appends ` (h:mm a)` to timed task titles so exact due times stay visible. |
| `EXCLUDE_UID_PREFIXES` | `['_blackboard.data.calendar.CalendarEntry-']` | UID prefixes to skip (class sessions). Set to `[]` to sync everything. |
| `CANCELED_PREFIX` | `'[Canceled] '` | Prefix added if an upcoming uncompleted task disappears from the feed. |
| `PROPERTY_PREFIX` | `'bb_task_uid:'` | `PropertiesService` key prefix storing `UID -> taskId` mappings. |
| `TRIGGER_INTERVAL_HOURS` | `1` | Trigger interval in hours (`1`, `2`, `4`, `6`, `8`, or `12`). |
| `WRITE_DELAY_MS` | `200` | Delay (ms) between Tasks API write calls. |

---

## Troubleshooting & Management
* **Check sync logs:** Open **Executions** in the left sidebar of Google Apps Script to inspect run status and counts.
* **Pause or stop syncing:** Run **`removeTriggers`** (`Code.gs`) or **`removeTasksTriggers`** (`Tasks.gs`) from the editor toolbar, or delete triggers under **Triggers**.
* **Missing `Tasks` error:** Make sure you added **Tasks API** under **Services (`+`)** in the Apps Script sidebar before running `Tasks.gs`.
