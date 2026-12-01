const TASKS_CONFIG = {
  BLACKBOARD_ICS_URL: '[INSERT YOUR BLACKBOARD ICS URL HERE]',
  TASK_LIST_ID: '',
  TASK_LIST_NAME: 'Blackboard Deadlines',
  DEFAULT_TIMEZONE: 'Asia/Manila',
  SYNC_LOOKBACK_DAYS: 30,
  SYNC_LOOKAHEAD_DAYS: 365,
  INCLUDE_DUE_TIME_IN_TITLE: false,
  USE_BRAILLE_TIME_PREFIX: true,
  SORT_BY_POSITION: true,
  EXCLUDE_UID_PREFIXES: ['_blackboard.data.calendar.CalendarEntry-'],
  CANCELED_PREFIX: '[Canceled] ',
  PROPERTY_PREFIX: 'bb_task_uid:',
  TRIGGER_INTERVAL_HOURS: 1,
  WRITE_DELAY_MS: 200,
};

function syncBlackboardToGoogleTasks() {
  if (typeof Tasks === 'undefined' || !Tasks.Tasks || !Tasks.Tasklists) {
    throw new Error(
      'Google Tasks API service is not enabled. In Apps Script, click Services (+) -> Tasks API -> Add.'
    );
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    Logger.log('Skipped run: another sync instance is currently holding the lock.');
    return null;
  }

  try {
    const now = new Date();
    const taskList = getOrCreateTaskList_();
    const taskListId = taskList.id;
    const icsText = tasksFetchIcsFeed_(TASKS_CONFIG.BLACKBOARD_ICS_URL);
    const parsedEvents = tasksParseIcsEvents_(icsText);

    const syncWindowStart = tasksAddDays_(now, -TASKS_CONFIG.SYNC_LOOKBACK_DAYS);
    const syncWindowEnd = tasksAddDays_(now, TASKS_CONFIG.SYNC_LOOKAHEAD_DAYS);

    const stats = {
      fetched: parsedEvents.length,
      skippedExcluded: 0,
      skippedOld: 0,
      skippedInvalid: 0,
      skippedCompleted: 0,
      created: 0,
      updated: 0,
      canceled: 0,
      unchanged: 0,
      reordered: 0,
    };

    if (parsedEvents.length === 0) {
      Logger.log(
        'Feed returned 0 events; skipping updates and cancellations to protect existing tasks.'
      );
      return stats;
    }

    const activeByUid = {};
    for (let i = 0; i < parsedEvents.length; i++) {
      const item = parsedEvents[i];
      if (!item.uid || !item.start) {
        stats.skippedInvalid++;
        continue;
      }
      if (tasksIsExcludedUid_(item.uid)) {
        stats.skippedExcluded++;
        continue;
      }

      const normalized = buildDesiredTask_(item);
      if (normalized.dueCheckMs < syncWindowStart.getTime()) {
        stats.skippedOld++;
        continue;
      }
      if (normalized.startMs > syncWindowEnd.getTime()) {
        continue;
      }

      activeByUid[normalized.uid] = normalized;
    }

    const existingTasksById = listAllTasksInList_(taskListId);
    const props = PropertiesService.getScriptProperties();
    const allProps = props.getProperties();
    const uidToTaskId = {};
    const propKeys = Object.keys(allProps);
    for (let i = 0; i < propKeys.length; i++) {
      const key = propKeys[i];
      if (key.indexOf(TASKS_CONFIG.PROPERTY_PREFIX) === 0) {
        const uid = key.substring(TASKS_CONFIG.PROPERTY_PREFIX.length);
        uidToTaskId[uid] = allProps[key];
      }
    }

    const activeUids = Object.keys(activeByUid);
    for (let i = 0; i < activeUids.length; i++) {
      const uid = activeUids[i];
      const desired = activeByUid[uid];
      const mappedTaskId = uidToTaskId[uid];
      const existing = mappedTaskId ? existingTasksById[mappedTaskId] : null;

      if (!existing) {
        const inserted = tasksWithRetry_(function () {
          return Tasks.Tasks.insert(
            {
              title: desired.title,
              notes: desired.notes,
              due: desired.due,
            },
            taskListId
          );
        }, 'tasksInsert:' + uid);

        props.setProperty(TASKS_CONFIG.PROPERTY_PREFIX + uid, inserted.id);
        uidToTaskId[uid] = inserted.id;
        existingTasksById[inserted.id] = inserted;
        stats.created++;
        Utilities.sleep(TASKS_CONFIG.WRITE_DELAY_MS);
      } else if (existing.status === 'completed') {
        stats.skippedCompleted++;
      } else {
        const existingTitle = existing.title || '';
        const existingNotes = tasksNormalizeText_(existing.notes);
        const desiredNotes = tasksNormalizeText_(desired.notes);
        const existingDueDate = (existing.due || '').substring(0, 10);
        const desiredDueDate = desired.due.substring(0, 10);

        if (
          existingTitle !== desired.title ||
          existingNotes !== desiredNotes ||
          existingDueDate !== desiredDueDate
        ) {
          const patched = tasksWithRetry_(function () {
            return Tasks.Tasks.patch(
              {
                title: desired.title,
                notes: desired.notes,
                due: desired.due,
              },
              taskListId,
              existing.id
            );
          }, 'tasksPatch:' + uid);
          existingTasksById[existing.id] = patched;
          stats.updated++;
          Utilities.sleep(TASKS_CONFIG.WRITE_DELAY_MS);
        } else {
          stats.unchanged++;
        }
      }
    }

    const todayYmd = Utilities.formatDate(
      now,
      TASKS_CONFIG.DEFAULT_TIMEZONE,
      'yyyy-MM-dd'
    );
    const storedUids = Object.keys(uidToTaskId);
    for (let i = 0; i < storedUids.length; i++) {
      const uid = storedUids[i];
      if (activeByUid[uid]) continue;

      const taskId = uidToTaskId[uid];
      const existing = existingTasksById[taskId];
      if (!existing) {
        props.deleteProperty(TASKS_CONFIG.PROPERTY_PREFIX + uid);
        continue;
      }
      if (existing.status === 'completed') continue;

      const existingDueYmd = (existing.due || '').substring(0, 10);
      if (existingDueYmd && existingDueYmd < todayYmd) continue;

      const currentTitle = existing.title || '';
      if (currentTitle.indexOf(TASKS_CONFIG.CANCELED_PREFIX) !== 0) {
        tasksWithRetry_(function () {
          return Tasks.Tasks.patch(
            { title: TASKS_CONFIG.CANCELED_PREFIX + currentTitle },
            taskListId,
            existing.id
          );
        }, 'tasksCancel:' + uid);
        stats.canceled++;
        Utilities.sleep(TASKS_CONFIG.WRITE_DELAY_MS);
      }
    }

    if (TASKS_CONFIG.SORT_BY_POSITION) {
      stats.reordered = sortTasksByPosition_(
        taskListId,
        activeByUid,
        uidToTaskId,
        existingTasksById,
        stats.created > 0
      );
    }

    Logger.log(
      'Tasks sync complete for "' +
        taskList.title +
        '" (' +
        taskListId +
        '): ' +
        JSON.stringify(stats)
    );
    return stats;
  } finally {
    lock.releaseLock();
  }
}

function setupTasksTrigger() {
  const interval = TASKS_CONFIG.TRIGGER_INTERVAL_HOURS;
  const validIntervals = [1, 2, 4, 6, 8, 12];
  if (validIntervals.indexOf(interval) === -1) {
    throw new Error(
      'TRIGGER_INTERVAL_HOURS must be one of 1, 2, 4, 6, 8, or 12 for Apps Script everyHours(). Got: ' +
        interval
    );
  }

  removeTasksTriggers();

  ScriptApp.newTrigger('syncBlackboardToGoogleTasks')
    .timeBased()
    .everyHours(interval)
    .create();

  Logger.log(
    'Installed time-driven trigger for syncBlackboardToGoogleTasks every ' +
      interval +
      ' hour(s).'
  );
}

function removeTasksTriggers() {
  const triggers = ScriptApp.getProjectTriggers();
  let removed = 0;
  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'syncBlackboardToGoogleTasks') {
      ScriptApp.deleteTrigger(triggers[i]);
      removed++;
    }
  }
  if (removed > 0) {
    Logger.log('Removed ' + removed + ' existing Tasks trigger(s).');
  }
}

function uninstallBlackboardTasks() {
  if (typeof Tasks === 'undefined' || !Tasks.Tasks || !Tasks.Tasklists) {
    throw new Error(
      'Google Tasks API service is not enabled. In Apps Script, click Services (+) -> Tasks API -> Add.'
    );
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    Logger.log('Skipped uninstall: another sync instance is currently holding the lock.');
    return null;
  }

  try {
    removeTasksTriggers();

    const taskList = findExistingTaskList_();
    const existingTasksById = taskList ? listAllTasksInList_(taskList.id) : {};
    const props = PropertiesService.getScriptProperties();
    const allProps = props.getProperties();
    const propKeys = Object.keys(allProps);

    const summary = {
      deletedTasks: 0,
      clearedKeys: 0,
      removedEmptyList: false,
    };

    for (let i = 0; i < propKeys.length; i++) {
      const key = propKeys[i];
      if (key.indexOf(TASKS_CONFIG.PROPERTY_PREFIX) !== 0) continue;

      const taskId = allProps[key];
      if (taskList && existingTasksById[taskId]) {
        try {
          tasksWithRetry_(function () {
            Tasks.Tasks.remove(taskList.id, taskId);
          }, 'tasksRemove:' + taskId);
          summary.deletedTasks++;
          Utilities.sleep(TASKS_CONFIG.WRITE_DELAY_MS);
        } catch (err) {
          Logger.log('Could not remove task ' + taskId + ': ' + err.message);
        }
      }

      props.deleteProperty(key);
      summary.clearedKeys++;
    }

    const configuredId = (TASKS_CONFIG.TASK_LIST_ID || '').trim();
    if (!configuredId && taskList) {
      const remaining = listAllTasksInList_(taskList.id);
      if (Object.keys(remaining).length === 0) {
        try {
          tasksWithRetry_(function () {
            Tasks.Tasklists.remove(taskList.id);
          }, 'tasklistsRemove:' + taskList.id);
          summary.removedEmptyList = true;
        } catch (err) {
          Logger.log('Could not remove empty task list: ' + err.message);
        }
      }
    }

    Logger.log('Uninstall complete: ' + JSON.stringify(summary));
    return summary;
  } finally {
    lock.releaseLock();
  }
}

function findExistingTaskList_() {
  const configuredId = (TASKS_CONFIG.TASK_LIST_ID || '').trim();
  if (configuredId) {
    return {
      id: configuredId,
      title: configuredId === '@default' ? 'My Tasks' : configuredId,
    };
  }

  let pageToken = null;
  do {
    const res = tasksWithRetry_(function () {
      const opts = { maxResults: 100 };
      if (pageToken) opts.pageToken = pageToken;
      return Tasks.Tasklists.list(opts);
    }, 'tasklistsList');

    const lists = res.items || [];
    for (let i = 0; i < lists.length; i++) {
      if (lists[i].title === TASKS_CONFIG.TASK_LIST_NAME) {
        return lists[i];
      }
    }
    pageToken = res.nextPageToken || null;
  } while (pageToken);

  return null;
}

function getOrCreateTaskList_() {
  const existing = findExistingTaskList_();
  if (existing) return existing;

  const created = tasksWithRetry_(function () {
    return Tasks.Tasklists.insert({ title: TASKS_CONFIG.TASK_LIST_NAME });
  }, 'tasklistsInsert');

  Logger.log(
    'Created Google Tasks list "' +
      TASKS_CONFIG.TASK_LIST_NAME +
      '" with ID: ' +
      created.id
  );
  return created;
}

function listAllTasksInList_(taskListId) {
  const byId = {};
  let pageToken = null;
  do {
    const res = tasksWithRetry_(function () {
      const opts = {
        showCompleted: true,
        showHidden: true,
        maxResults: 100,
      };
      if (pageToken) opts.pageToken = pageToken;
      return Tasks.Tasks.list(taskListId, opts);
    }, 'tasksList');

    const items = res.items || [];
    for (let i = 0; i < items.length; i++) {
      if (!items[i].deleted) {
        byId[items[i].id] = items[i];
      }
    }
    pageToken = res.nextPageToken || null;
  } while (pageToken);

  return byId;
}

function buildDesiredTask_(item) {
  const tz = TASKS_CONFIG.DEFAULT_TIMEZONE;
  const baseTitle = item.title || 'Untitled Blackboard Deadline';
  const start = item.start;
  const end = item.end || item.start;

  let dueYmd;
  let title = baseTitle;
  let dueLabel;
  let dueCheckMs;

  if (item.isAllDay) {
    const scriptTz = tasksGetScriptTimeZone_(tz);
    dueYmd = Utilities.formatDate(start, scriptTz, 'yyyy-MM-dd');
    dueLabel = 'Due: All day, ' + Utilities.formatDate(start, scriptTz, 'MM/dd/yy');
    if (TASKS_CONFIG.USE_BRAILLE_TIME_PREFIX) {
      title = String.fromCodePoint(0x28FF) + ' ' + title;
    }
    dueCheckMs =
      item.end && item.end.getTime() > item.start.getTime()
        ? item.end.getTime()
        : tasksAddDays_(start, 1).getTime();
  } else {
    dueYmd = Utilities.formatDate(end, tz, 'yyyy-MM-dd');
    const timeStr = Utilities.formatDate(end, tz, 'hh:mm a');
    const dateStr = Utilities.formatDate(end, tz, 'MM/dd/yy');
    if (TASKS_CONFIG.INCLUDE_DUE_TIME_IN_TITLE) {
      title = baseTitle + ' (' + timeStr + ')';
    }
    if (TASKS_CONFIG.USE_BRAILLE_TIME_PREFIX) {
      title = timeToBraillePrefix_(end, tz) + ' ' + title;
    }
    dueLabel = 'Due: ' + timeStr + ', ' + dateStr;
    dueCheckMs = end.getTime();
  }

  const noteLines = [dueLabel];
  if (item.location) {
    noteLines.push('Location: ' + item.location);
  }
  if (item.description) {
    noteLines.push('');
    noteLines.push(item.description);
  }

  return {
    uid: item.uid,
    title: title,
    notes: noteLines.join('\n'),
    due: dueYmd + 'T00:00:00.000Z',
    startMs: start.getTime(),
    dueCheckMs: dueCheckMs,
  };
}

function timeToBraillePrefix_(date, tz) {
  const hm = Utilities.formatDate(date, tz, 'HH:mm');
  const parts = hm.split(':');
  const hour = Number(parts[0]);
  const minute = Number(parts[1]);
  const totalMinutes = Math.max(0, Math.min(1439, hour * 60 + minute));
  const slot = Math.floor((totalMinutes * 255) / 1440);
  return String.fromCodePoint(0x2801 + slot);
}

function sortTasksByPosition_(
  taskListId,
  activeByUid,
  uidToTaskId,
  existingTasksById,
  hadCreates
) {
  const tasksMap = hadCreates ? listAllTasksInList_(taskListId) : existingTasksById;
  const activeItems = [];
  const uids = Object.keys(activeByUid);

  for (let i = 0; i < uids.length; i++) {
    const uid = uids[i];
    const taskId = uidToTaskId[uid];
    const existing = taskId ? tasksMap[taskId] : null;
    if (!existing || existing.status === 'completed') continue;
    activeItems.push({
      uid: uid,
      id: taskId,
      dueCheckMs: activeByUid[uid].dueCheckMs,
      title: activeByUid[uid].title,
    });
  }

  if (activeItems.length <= 1) return 0;

  activeItems.sort(function (a, b) {
    if (a.dueCheckMs !== b.dueCheckMs) return a.dueCheckMs - b.dueCheckMs;
    if (a.title < b.title) return -1;
    if (a.title > b.title) return 1;
    if (a.uid < b.uid) return -1;
    if (a.uid > b.uid) return 1;
    return 0;
  });

  const desiredIds = [];
  const desiredIndexById = {};
  for (let i = 0; i < activeItems.length; i++) {
    desiredIds.push(activeItems[i].id);
    desiredIndexById[activeItems[i].id] = i;
  }

  const currentIds = desiredIds.slice().sort(function (idA, idB) {
    const posA = tasksMap[idA].position || '';
    const posB = tasksMap[idB].position || '';
    if (posA < posB) return -1;
    if (posA > posB) return 1;
    return 0;
  });

  const seq = [];
  for (let i = 0; i < currentIds.length; i++) {
    seq.push(desiredIndexById[currentIds[i]]);
  }

  const n = seq.length;
  const dp = new Array(n);
  const prev = new Array(n);
  let bestLen = 0;
  let bestEnd = 0;

  for (let i = 0; i < n; i++) {
    dp[i] = 1;
    prev[i] = -1;
    for (let j = 0; j < i; j++) {
      if (seq[j] < seq[i] && dp[j] + 1 > dp[i]) {
        dp[i] = dp[j] + 1;
        prev[i] = j;
      }
    }
    if (dp[i] > bestLen) {
      bestLen = dp[i];
      bestEnd = i;
    }
  }

  const inLis = {};
  for (let k = bestEnd; k !== -1; k = prev[k]) {
    inLis[seq[k]] = true;
  }

  let moved = 0;
  for (let i = 0; i < desiredIds.length; i++) {
    if (inLis[i]) continue;
    const taskId = desiredIds[i];
    tasksWithRetry_(function () {
      if (i === 0) {
        return Tasks.Tasks.move(taskListId, taskId);
      }
      return Tasks.Tasks.move(taskListId, taskId, {
        previous: desiredIds[i - 1],
      });
    }, 'tasksMove:' + taskId);
    moved++;
    Utilities.sleep(TASKS_CONFIG.WRITE_DELAY_MS);
  }

  return moved;
}

function tasksFetchIcsFeed_(url) {
  if (!url || !/^https?:\/\//i.test(url)) {
    throw new Error('Invalid BLACKBOARD_ICS_URL: ' + url);
  }

  const response = tasksWithRetry_(function () {
    return UrlFetchApp.fetch(url, {
      muteHttpExceptions: true,
      followRedirects: true,
    });
  }, 'fetchIcsFeed');

  const status = response.getResponseCode();
  const body = response.getContentText() || '';

  if (status !== 200) {
    throw new Error(
      'Blackboard feed returned HTTP ' + status + ' (aborting sync to protect tasks).'
    );
  }
  if (body.indexOf('BEGIN:VCALENDAR') === -1 || body.indexOf('END:VCALENDAR') === -1) {
    throw new Error(
      'Response did not contain a valid VCALENDAR payload (aborting sync).'
    );
  }

  return body;
}

function tasksParseIcsEvents_(icsText) {
  const unfolded = icsText.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);

  const events = [];
  let current = null;
  let nestedDepth = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;

    if (line === 'BEGIN:VEVENT') {
      current = {
        uid: '',
        title: '',
        description: '',
        location: '',
        start: null,
        end: null,
        isAllDay: false,
      };
      nestedDepth = 0;
      continue;
    }

    if (line === 'END:VEVENT') {
      if (current) {
        events.push(current);
        current = null;
      }
      nestedDepth = 0;
      continue;
    }

    if (!current) continue;

    if (line.indexOf('BEGIN:') === 0) {
      nestedDepth++;
      continue;
    }
    if (line.indexOf('END:') === 0) {
      if (nestedDepth > 0) nestedDepth--;
      continue;
    }
    if (nestedDepth > 0) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;

    const left = line.substring(0, colonIdx);
    const rawValue = line.substring(colonIdx + 1);
    const parts = left.split(';');
    const propName = parts[0].toUpperCase();
    const params = tasksParseIcsParams_(parts.slice(1));

    if (propName === 'UID') {
      current.uid = rawValue.trim();
    } else if (propName === 'SUMMARY') {
      current.title = tasksUnescapeIcsText_(rawValue).trim();
    } else if (propName === 'DESCRIPTION') {
      current.description = tasksUnescapeIcsText_(rawValue).trim();
    } else if (propName === 'LOCATION') {
      current.location = tasksUnescapeIcsText_(rawValue).trim();
    } else if (propName === 'DTSTART') {
      const parsedStart = tasksParseIcsDate_(
        rawValue,
        params,
        TASKS_CONFIG.DEFAULT_TIMEZONE
      );
      current.start = parsedStart.date;
      current.isAllDay = parsedStart.isAllDay;
    } else if (propName === 'DTEND') {
      const parsedEnd = tasksParseIcsDate_(
        rawValue,
        params,
        TASKS_CONFIG.DEFAULT_TIMEZONE
      );
      current.end = parsedEnd.date;
    }
  }

  return events;
}

function tasksParseIcsParams_(paramTokens) {
  const params = {};
  for (let i = 0; i < paramTokens.length; i++) {
    const eqIdx = paramTokens[i].indexOf('=');
    if (eqIdx <= 0) continue;
    const key = paramTokens[i].substring(0, eqIdx).trim().toUpperCase();
    const val = paramTokens[i]
      .substring(eqIdx + 1)
      .trim()
      .replace(/^"|"$/g, '');
    params[key] = val;
  }
  return params;
}

function tasksUnescapeIcsText_(value) {
  if (!value) return '';
  return value.replace(/\\([\\,;nN])/g, function (_, ch) {
    if (ch === 'n' || ch === 'N') return '\n';
    return ch;
  });
}

function tasksParseIcsDate_(rawValue, params, defaultTz) {
  const val = (rawValue || '').trim();
  const isDateOnly =
    (params.VALUE && params.VALUE.toUpperCase() === 'DATE') ||
    /^\d{8}$/.test(val);

  if (isDateOnly) {
    const ymd = val.substring(0, 8);
    const scriptTz = tasksGetScriptTimeZone_(defaultTz);
    return {
      date: Utilities.parseDate(ymd, scriptTz, 'yyyyMMdd'),
      isAllDay: true,
    };
  }

  if (/^\d{8}T\d{6}Z$/i.test(val)) {
    return {
      date: Utilities.parseDate(val.substring(0, 15), 'UTC', "yyyyMMdd'T'HHmmss"),
      isAllDay: false,
    };
  }

  const cleanVal = val.substring(0, 15);
  const tz = params.TZID || defaultTz;
  try {
    return {
      date: Utilities.parseDate(cleanVal, tz, "yyyyMMdd'T'HHmmss"),
      isAllDay: false,
    };
  } catch (e) {
    Logger.log(
      'Unrecognized TZID "' + tz + '"; falling back to ' + defaultTz + '.'
    );
    return {
      date: Utilities.parseDate(cleanVal, defaultTz, "yyyyMMdd'T'HHmmss"),
      isAllDay: false,
    };
  }
}

function tasksIsExcludedUid_(uid) {
  for (let i = 0; i < TASKS_CONFIG.EXCLUDE_UID_PREFIXES.length; i++) {
    if (uid.indexOf(TASKS_CONFIG.EXCLUDE_UID_PREFIXES[i]) === 0) return true;
  }
  return false;
}

function tasksNormalizeText_(text) {
  return (text || '').replace(/\r\n/g, '\n').trim();
}

function tasksAddDays_(date, days) {
  const result = new Date(date.getTime());
  result.setDate(result.getDate() + days);
  return result;
}

function tasksGetScriptTimeZone_(fallbackTz) {
  try {
    if (typeof Session !== 'undefined' && Session.getScriptTimeZone) {
      return Session.getScriptTimeZone() || fallbackTz;
    }
  } catch (e) {
  }
  return fallbackTz;
}

function tasksWithRetry_(fn, label) {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return fn();
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      const isTransient =
        /too many|rate|limit|service invoked|timeout|unavailable|503|429/i.test(msg);
      if (!isTransient || attempt === maxAttempts) {
        throw new Error('[' + label + '] ' + msg);
      }
      const backoffMs = attempt * 1000;
      Logger.log('Retrying ' + label + ' after ' + backoffMs + 'ms: ' + msg);
      Utilities.sleep(backoffMs);
    }
  }
}
