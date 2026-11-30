# Put Your Blackboard Deadlines on Google Tasks

This free setup copies your Blackboard homework and exam due dates into a separate **`Blackboard Deadlines`** list in Google Tasks every hour. Google's built-in calendar link takes up to 24 hours to update, so this keeps your phone and to-do apps up to date much faster.

* **Is this safe?** Yes. The code runs inside your own Google account, and only you can see your deadlines or edit your tasks.
* **Does my laptop need to stay on?** No. Once you finish this 5-minute setup, Google runs it in the background even when your laptop is off.
* **Will Blackboard or Google ban me?** No. Checking once an hour uses well under 1% of Google's free daily limit and looks like normal calendar syncing to Blackboard.

---

## Step 1: Copy Your Blackboard Calendar Link

You must do this on a **laptop or desktop browser**. The Blackboard phone app does not show this link.

### If your Blackboard has a dark sidebar on the left (Blackboard Ultra)
1. Click **Calendar** in the main left sidebar. Do **not** open a specific class first.
2. Click the **gear icon** (**Calendar Settings**) in the top-right corner.
3. Click the **three dots (`...`)** at the top of the settings panel, then click **Share Calendar**.
4. Copy the link shown in the pop-up box.

### If your Blackboard has tabs at the top and a white sidebar (Blackboard Original)
1. Click **Tools**, then click **Calendar**.
2. Scroll all the way down the left sidebar under your class list.
3. Click **Get External Calendar Link** and copy the link shown.

> **Check:** Look at what you copied. It should start with `https://` and end with `.ics`.

*(Keep this link private. Anyone with it can view your school deadlines.)*

---

## Step 2: Create a Blank Google Script and Turn On Tasks

1. Go to [script.google.com](https://script.google.com) and sign in with the Google account you use on your phone.
2. Click **New project** in the top-left corner.
3. Click **Untitled project** at the top and rename it to **`Blackboard Deadlines Sync`**.
4. In the left sidebar next to **Services**, click **`+`**.
5. Pick **Tasks API** (or **Google Tasks API**) in the list, leave the **Identifier** box as **`Tasks`**, and click **Add**.

> **Check:** Look at the left sidebar under **Services**. Make sure the word **`Tasks`** is listed there before you move on.

---

## Step 3: Paste the Code and Add Your Blackboard Link

1. Open [**Code.gs**](./Code.gs) in a new browser tab.
2. Click the **Copy raw file** button (the two overlapping squares icon near the top-right of the code box).
3. Go back to your Google script tab, click inside the code box, press **Ctrl + A** (or **Cmd + A** on Mac), press **Backspace**, and press **Ctrl + V** (or **Cmd + V**) to paste.
4. Look at **Line 2** at the top of the box. Highlight only the text inside the single quotes and paste your Blackboard link there. **Do not delete the `'single quotes'` or the comma at the end.**

**Before:**
```javascript
  BLACKBOARD_ICS_URL: '[INSERT YOUR BLACKBOARD ICS URL HERE]',
```

**After (example):**
```javascript
  BLACKBOARD_ICS_URL: 'https://your-school.blackboard.com/.../learn.ics',
```

5. Leave **Line 3** (`TASK_LIST_ID: '',`) blank so your Blackboard deadlines stay in their own separate **`Blackboard Deadlines`** list instead of mixing with your personal tasks.
6. Press **Ctrl + S** (or **Cmd + S**) to save.

> **Check:** Make sure Line 2 still starts with `'https://` and ends with `',`, and make sure **`Tasks`** still appears under **Services** on the left.

---

## Step 4: Set Your Time Zone

1. Click the **gear icon** (**Project Settings**) on the far-left menu.
2. Under **Time zone**, pick your local time zone (for the Philippines, choose **`(GMT+08:00) Philippine Standard Time - Manila`**).
3. Click **`< >`** (**Editor**) on the far-left menu to go back to your code.

---

## Step 5: Run the First Sync and Click "Allow"

1. In the top bar next to **Debug**, make sure **`syncBlackboardToGoogleTasks`** is picked in the dropdown.
2. Click **Run**.
3. Google will ask for permission:
   * Click **Review permissions**, then pick your Google account.
   * You will see a warning that says **"Google hasn't verified this app"**. That is normal because you made this private script yourself.
   * Click **Advanced** (bottom-left), click **Go to Blackboard Deadlines Sync (unsafe)**, and click **Allow**.

> **Check:** Wait a few seconds for the **Execution log** box at the bottom to finish. You should see blue text ending with `Tasks sync complete` and no red lines.
>
> To view your new list, open [Google Calendar](https://calendar.google.com), click the **blue checkmark** button at the top-right to switch to **Tasks**, click **`≡`** at the top-left, and make sure **`Blackboard Deadlines`** is checked under **Lists**.

---

## Step 6: Turn On Hourly Updates

1. In the same top dropdown next to **Debug**, switch from `syncBlackboardToGoogleTasks` to **`setupTasksTrigger`**.
2. Click **Run**.

> **Check:** Click the **alarm clock icon** (**Triggers**) on the far-left menu. You should see one row for **`syncBlackboardToGoogleTasks`** set to run **Every hour**.

### Why is there a little dot symbol (`⠁`–`⣿`) before each task?
It is **not a glitch**. Google only lets scripts save the due **date** on a task, not the clock time (`11:59 PM`).
* That 1-character Braille dot symbol (`⠁` for early morning up to `⣿` for late night) acts like a tiny invisible clock so apps that sort alphabetically still keep earlier tasks above later ones on the same day.
* Your tasks are also sorted in exact time order automatically, and the exact clock time sits inside each task's notes (like `Due: 11:59 PM, 12/31/26`).
* Once you check off a task, the script leaves it checked off.
* **Prefer plain task names without the dot symbol?** Change **Line 9** (`USE_BRAILLE_TIME_PREFIX: true,`) to `false` in `Code.gs`, press **Ctrl + S**, and click **Run** once to remove the dots from your tasks.

---

## If You See a Red Error

* **`Error: Google Tasks API service is not enabled...`**
  You skipped turning on Tasks in Step 2. Under **Editor (`< >`)**, click **`+`** next to **Services** on the left, pick **Tasks API** (or **Google Tasks API**), click **Add**, make sure **`Tasks`** shows under **Services**, press **Ctrl + S**, and click **Run** again.
* **`Error: Invalid BLACKBOARD_ICS_URL...`**
  Your link on **Line 2** is still the placeholder, is missing `https://`, or lost its `'single quotes'`. Check that Line 2 looks like `BLACKBOARD_ICS_URL: 'https://...',` and press **Ctrl + S** before running again.
* **I do not see "Share Calendar" or "Get External Calendar Link" in Blackboard**
  First, make sure you are on a **laptop or desktop browser** (not the phone app) and clicked **Calendar** from the **main left sidebar** (not inside a single course). If you still only see **Add Calendar**, your school IT team turned off calendar sharing for student accounts.

---

<details>
<summary><strong>How to pause or completely remove this (click to open)</strong></summary>

> **Important:** Do **not** delete your Google script project first. Turn off the hourly schedule first so Google stops running it in the background.

### Just want to pause updates (and keep your current deadlines)?
1. Open your project on [script.google.com](https://script.google.com).
2. In the top dropdown next to **Debug**, pick **`removeTasksTriggers`** and click **Run**.

### Completely remove the sync and delete synced Blackboard tasks
1. Open your **exact same** project on [script.google.com](https://script.google.com). Do **not** make a new project, or it will not remember which tasks it added.
2. In the top dropdown next to **Debug**, pick **`uninstallBlackboardTasks`** and click **Run**. This stops hourly updates, deletes only the Blackboard tasks the script added (leaving your personal tasks alone), and deletes the **Blackboard Deadlines** list if it is empty.
3. Delete the project on [script.google.com](https://script.google.com) (and optionally remove **`Blackboard Deadlines Sync`** at [myaccount.google.com/permissions](https://myaccount.google.com/permissions)).

**Still seeing leftover tasks, or already deleted your old project?**
* If your tasks are in the **`Blackboard Deadlines`** list, open [tasks.google.com](https://tasks.google.com), pick **`Blackboard Deadlines`**, click **`⋮`**, and click **Delete list**.
* To make sure nothing keeps running in the background, open [script.google.com/home/triggers](https://script.google.com/home/triggers), click **`⋮`** → **Delete trigger** on any leftover row, and remove **`Blackboard Deadlines Sync`** (or **`Untitled project`**) at [myaccount.google.com/permissions](https://myaccount.google.com/permissions).

> **Check:** Open [script.google.com/home/triggers](https://script.google.com/home/triggers). You should not see any row for `syncBlackboardToGoogleTasks`.

</details>

---

<details>
<summary><strong>Optional tweaks (for later)</strong></summary>

### Settings you can edit at the top of `Code.gs`
| Setting | Default | What it changes |
| :--- | :--- | :--- |
| `BLACKBOARD_ICS_URL` | `'[INSERT YOUR BLACKBOARD ICS URL HERE]'` | Your private Blackboard calendar link. |
| `TASK_LIST_ID` | `''` | Leave blank for a separate **Blackboard Deadlines** list. Put `'@default'` if a phone app only reads your main **My Tasks** list. |
| `TASK_LIST_NAME` | `'Blackboard Deadlines'` | Name of the separate task list created when `TASK_LIST_ID` is blank. |
| `DEFAULT_TIMEZONE` | `'Asia/Manila'` | Time zone used for due dates and clock times (IANA name). |
| `SYNC_LOOKBACK_DAYS` | `30` | How many days back to still copy deadlines from. |
| `SYNC_LOOKAHEAD_DAYS` | `365` | How many days ahead to copy deadlines. |
| `INCLUDE_DUE_TIME_IN_TITLE` | `false` | Set to `true` to add `(11:59 PM)` to the end of task titles. By default, the exact due time is kept inside the task notes only. |
| `USE_BRAILLE_TIME_PREFIX` | `true` | Adds a 1-character dot marker (`⠁`–`⣿`) at the start of each task name so apps sorting alphabetically keep same-day deadlines in exact time order. Set to `false` for plain titles. |
| `SORT_BY_POSITION` | `true` | Automatically orders tasks in your list from earliest due time to latest. Set to `false` to leave Google Tasks order untouched. |
| `EXCLUDE_UID_PREFIXES` | `['_blackboard.data.calendar.CalendarEntry-']` | Skips class schedule blocks so only homework and exams appear. Change to `[]` to include classes too. |
| `CANCELED_PREFIX` | `'[Canceled] '` | Words added in front of an upcoming task if a teacher removes it from Blackboard. |
| `PROPERTY_PREFIX` | `'bb_task_uid:'` | Internal `PropertiesService` prefix used to track synced tasks. |
| `TRIGGER_INTERVAL_HOURS` | `1` | How often to sync in hours (`1`, `2`, `4`, `6`, `8`, or `12`). Run `setupTasksTrigger` again after changing. |
| `WRITE_DELAY_MS` | `200` | Short pause (in milliseconds) between task edits. |

</details>
