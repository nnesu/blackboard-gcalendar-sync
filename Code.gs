const CONFIG = {
  BLACKBOARD_ICS_URL: '[INSERT YOUR BLACKBOARD ICS URL HERE]',
  GOOGLE_CALENDAR_ID: '',
  CALENDAR_NAME: 'Blackboard Deadlines',
  DEFAULT_TIMEZONE: 'Asia/Manila',
  SYNC_LOOKBACK_DAYS: 30,
  QUERY_LOOKBACK_BUFFER_DAYS: 14,
  SYNC_LOOKAHEAD_DAYS: 365,
  ZERO_DURATION_BLOCK_MINUTES: 30,
  EXCLUDE_UID_PREFIXES: ['_blackboard.data.calendar.CalendarEntry-'],
  CANCELED_PREFIX: '[Canceled] ',
  TAG_KEY: 'bb_uid',
  TRIGGER_INTERVAL_HOURS: 1,
  WRITE_DELAY_MS: 200,
};

function syncBlackboardToGoogleCalendar() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    Logger.log('Skipped run: another sync instance is currently holding the lock.');
    return null;
  }

  try {
    const now = new Date();
    const calendar = getOrCreateCalendar_();
    const icsText = fetchIcsFeed_(CONFIG.BLACKBOARD_ICS_URL);
    const parsedEvents = parseIcsEvents_(icsText);

    const syncWindowStart = addDays_(now, -CONFIG.SYNC_LOOKBACK_DAYS);
    const queryStart = addDays_(
      now,
      -(CONFIG.SYNC_LOOKBACK_DAYS + CONFIG.QUERY_LOOKBACK_BUFFER_DAYS)
    );
    const queryEnd = addDays_(now, CONFIG.SYNC_LOOKAHEAD_DAYS);

    const stats = {
      fetched: parsedEvents.length,
      skippedExcluded: 0,
      skippedOld: 0,
      skippedInvalid: 0,
      created: 0,
      updated: 0,
      canceled: 0,
      unchanged: 0,
    };

    const activeByUid = {};
    for (let i = 0; i < parsedEvents.length; i++) {
      const item = parsedEvents[i];
      if (!item.uid || !item.start) {
        stats.skippedInvalid++;
        continue;
      }
      if (isExcludedUid_(item.uid)) {
        stats.skippedExcluded++;
        continue;
      }

      const normalized = normalizeEventTiming_(item);
      if (normalized.end.getTime() < syncWindowStart.getTime()) {
        stats.skippedOld++;
        continue;
      }
      if (normalized.start.getTime() > queryEnd.getTime()) {
        continue;
      }

      activeByUid[normalized.uid] = normalized;
    }

    const existingEvents = withRetry_(function () {
      return calendar.getEvents(queryStart, queryEnd);
    }, 'getEvents');

    const existingByUid = {};
    for (let i = 0; i < existingEvents.length; i++) {
      const ev = existingEvents[i];
      const uid = ev.getTag(CONFIG.TAG_KEY);
      if (!uid) continue;

      if (existingByUid[uid]) {
        Logger.log('Warning: duplicate calendar event found for bb_uid=' + uid);
        continue;
      }
      existingByUid[uid] = ev;
    }

    const activeUids = Object.keys(activeByUid);
    for (let i = 0; i < activeUids.length; i++) {
      const uid = activeUids[i];
      const desired = activeByUid[uid];
      const existing = existingByUid[uid];

      if (!existing) {
        createCalendarEvent_(calendar, desired);
        stats.created++;
        Utilities.sleep(CONFIG.WRITE_DELAY_MS);
      } else {
        const changed = updateCalendarEventIfNeeded_(calendar, existing, desired);
        if (changed) {
          stats.updated++;
          Utilities.sleep(CONFIG.WRITE_DELAY_MS);
        } else {
          stats.unchanged++;
        }
      }
    }

    const existingUids = Object.keys(existingByUid);
    for (let i = 0; i < existingUids.length; i++) {
      const uid = existingUids[i];
      if (activeByUid[uid]) continue;

      const existing = existingByUid[uid];
      const existingEnd = existing.isAllDayEvent()
        ? existing.getAllDayEndDate()
        : existing.getEndTime();

      if (existingEnd.getTime() <= now.getTime()) continue;

      const currentTitle = existing.getTitle() || '';
      if (currentTitle.indexOf(CONFIG.CANCELED_PREFIX) !== 0) {
        withRetry_(function () {
          existing.setTitle(CONFIG.CANCELED_PREFIX + currentTitle);
        }, 'cancelEvent:' + uid);
        stats.canceled++;
        Utilities.sleep(CONFIG.WRITE_DELAY_MS);
      }
    }

    Logger.log(
      'Sync complete for "' +
        calendar.getName() +
        '" (' +
        calendar.getId() +
        '): ' +
        JSON.stringify(stats)
    );
    return stats;
  } finally {
    lock.releaseLock();
  }
}

function setupTrigger() {
  const interval = CONFIG.TRIGGER_INTERVAL_HOURS;
  const validIntervals = [1, 2, 4, 6, 8, 12];
  if (validIntervals.indexOf(interval) === -1) {
    throw new Error(
      'TRIGGER_INTERVAL_HOURS must be one of 1, 2, 4, 6, 8, or 12 for Apps Script everyHours(). Got: ' +
        interval
    );
  }

  removeTriggers();

  ScriptApp.newTrigger('syncBlackboardToGoogleCalendar')
    .timeBased()
    .everyHours(interval)
    .create();

  Logger.log(
    'Installed time-driven trigger for syncBlackboardToGoogleCalendar every ' +
      interval +
      ' hour(s).'
  );
}

function removeTriggers() {
  const triggers = ScriptApp.getProjectTriggers();
  let removed = 0;
  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'syncBlackboardToGoogleCalendar') {
      ScriptApp.deleteTrigger(triggers[i]);
      removed++;
    }
  }
  if (removed > 0) {
    Logger.log('Removed ' + removed + ' existing trigger(s).');
  }
}

function getOrCreateCalendar_() {
  const configuredId = (CONFIG.GOOGLE_CALENDAR_ID || '').trim();
  if (configuredId) {
    const cal = CalendarApp.getCalendarById(configuredId);
    if (!cal) {
      throw new Error(
        'Calendar not found for GOOGLE_CALENDAR_ID="' +
          configuredId +
          '". Check the ID or leave GOOGLE_CALENDAR_ID blank to auto-create.'
      );
    }
    return cal;
  }

  const matches = CalendarApp.getCalendarsByName(CONFIG.CALENDAR_NAME);
  if (matches && matches.length > 0) {
    if (matches.length > 1) {
      Logger.log(
        'Warning: multiple calendars named "' +
          CONFIG.CALENDAR_NAME +
          '" found. Using first ID: ' +
          matches[0].getId() +
          '. Set CONFIG.GOOGLE_CALENDAR_ID to pin a specific calendar.'
      );
    }
    return matches[0];
  }

  const created = CalendarApp.createCalendar(CONFIG.CALENDAR_NAME, {
    timeZone: CONFIG.DEFAULT_TIMEZONE,
  });
  Logger.log(
    'Created secondary calendar "' +
      CONFIG.CALENDAR_NAME +
      '" with ID: ' +
      created.getId()
  );
  return created;
}

function fetchIcsFeed_(url) {
  if (!url || !/^https?:\/\//i.test(url)) {
    throw new Error('Invalid BLACKBOARD_ICS_URL: ' + url);
  }

  const response = withRetry_(function () {
    return UrlFetchApp.fetch(url, {
      muteHttpExceptions: true,
      followRedirects: true,
    });
  }, 'fetchIcsFeed');

  const status = response.getResponseCode();
  const body = response.getContentText() || '';

  if (status !== 200) {
    throw new Error(
      'Blackboard feed returned HTTP ' + status + ' (aborting sync to protect events).'
    );
  }
  if (body.indexOf('BEGIN:VCALENDAR') === -1 || body.indexOf('END:VCALENDAR') === -1) {
    throw new Error(
      'Response did not contain a valid VCALENDAR payload (aborting sync).'
    );
  }

  return body;
}

function parseIcsEvents_(icsText) {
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
    const params = parseIcsParams_(parts.slice(1));

    if (propName === 'UID') {
      current.uid = rawValue.trim();
    } else if (propName === 'SUMMARY') {
      current.title = unescapeIcsText_(rawValue).trim();
    } else if (propName === 'DESCRIPTION') {
      current.description = unescapeIcsText_(rawValue).trim();
    } else if (propName === 'LOCATION') {
      current.location = unescapeIcsText_(rawValue).trim();
    } else if (propName === 'DTSTART') {
      const parsedStart = parseIcsDate_(rawValue, params, CONFIG.DEFAULT_TIMEZONE);
      current.start = parsedStart.date;
      current.isAllDay = parsedStart.isAllDay;
    } else if (propName === 'DTEND') {
      const parsedEnd = parseIcsDate_(rawValue, params, CONFIG.DEFAULT_TIMEZONE);
      current.end = parsedEnd.date;
    }
  }

  return events;
}

function parseIcsParams_(paramTokens) {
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

function unescapeIcsText_(value) {
  if (!value) return '';
  return value.replace(/\\([\\,;nN])/g, function (_, ch) {
    if (ch === 'n' || ch === 'N') return '\n';
    return ch;
  });
}

function parseIcsDate_(rawValue, params, defaultTz) {
  const val = (rawValue || '').trim();
  const isDateOnly =
    (params.VALUE && params.VALUE.toUpperCase() === 'DATE') ||
    /^\d{8}$/.test(val);

  if (isDateOnly) {
    const ymd = val.substring(0, 8);
    const scriptTz = getScriptTimeZone_(defaultTz);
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

function normalizeEventTiming_(item) {
  const title = item.title || 'Untitled Blackboard Deadline';
  let start = new Date(item.start.getTime());
  let end = item.end ? new Date(item.end.getTime()) : new Date(item.start.getTime());

  if (item.isAllDay) {
    if (end.getTime() <= start.getTime()) {
      end = addDays_(start, 1);
    }
  } else if (end.getTime() <= start.getTime()) {
    start = new Date(
      end.getTime() - CONFIG.ZERO_DURATION_BLOCK_MINUTES * 60 * 1000
    );
  }

  return {
    uid: item.uid,
    title: title,
    description: item.description || '',
    location: item.location || '',
    start: start,
    end: end,
    isAllDay: item.isAllDay,
  };
}

function createCalendarEvent_(calendar, desired) {
  const options = {};
  if (desired.description) options.description = desired.description;
  if (desired.location) options.location = desired.location;

  const created = withRetry_(function () {
    if (desired.isAllDay) {
      return calendar.createAllDayEvent(
        desired.title,
        desired.start,
        desired.end,
        options
      );
    }
    return calendar.createEvent(
      desired.title,
      desired.start,
      desired.end,
      options
    );
  }, 'createEvent:' + desired.uid);

  withRetry_(function () {
    created.setTag(CONFIG.TAG_KEY, desired.uid);
  }, 'setTag:' + desired.uid);
}

function updateCalendarEventIfNeeded_(calendar, existing, desired) {
  const existingIsAllDay = existing.isAllDayEvent();

  if (existingIsAllDay !== desired.isAllDay) {
    withRetry_(function () {
      existing.deleteEvent();
    }, 'deleteForModeSwitch:' + desired.uid);
    createCalendarEvent_(calendar, desired);
    return true;
  }

  let changed = false;

  const existingTitle = existing.getTitle() || '';
  if (existingTitle !== desired.title) {
    withRetry_(function () {
      existing.setTitle(desired.title);
    }, 'setTitle:' + desired.uid);
    changed = true;
  }

  const existingDesc = normalizeText_(existing.getDescription());
  const desiredDesc = normalizeText_(desired.description);
  if (existingDesc !== desiredDesc) {
    withRetry_(function () {
      existing.setDescription(desired.description);
    }, 'setDescription:' + desired.uid);
    changed = true;
  }

  const existingLoc = normalizeText_(existing.getLocation());
  const desiredLoc = normalizeText_(desired.location);
  if (existingLoc !== desiredLoc) {
    withRetry_(function () {
      existing.setLocation(desired.location);
    }, 'setLocation:' + desired.uid);
    changed = true;
  }

  if (desired.isAllDay) {
    const tz = getScriptTimeZone_(CONFIG.DEFAULT_TIMEZONE);
    const curStartKey = Utilities.formatDate(
      existing.getAllDayStartDate(),
      tz,
      'yyyy-MM-dd'
    );
    const curEndKey = Utilities.formatDate(
      existing.getAllDayEndDate(),
      tz,
      'yyyy-MM-dd'
    );
    const newStartKey = Utilities.formatDate(desired.start, tz, 'yyyy-MM-dd');
    const newEndKey = Utilities.formatDate(desired.end, tz, 'yyyy-MM-dd');

    if (curStartKey !== newStartKey || curEndKey !== newEndKey) {
      withRetry_(function () {
        existing.setAllDayDates(desired.start, desired.end);
      }, 'setAllDayDates:' + desired.uid);
      changed = true;
    }
  } else {
    const curStartSec = Math.floor(existing.getStartTime().getTime() / 1000);
    const curEndSec = Math.floor(existing.getEndTime().getTime() / 1000);
    const newStartSec = Math.floor(desired.start.getTime() / 1000);
    const newEndSec = Math.floor(desired.end.getTime() / 1000);

    if (curStartSec !== newStartSec || curEndSec !== newEndSec) {
      withRetry_(function () {
        existing.setTime(desired.start, desired.end);
      }, 'setTime:' + desired.uid);
      changed = true;
    }
  }

  return changed;
}

function isExcludedUid_(uid) {
  for (let i = 0; i < CONFIG.EXCLUDE_UID_PREFIXES.length; i++) {
    if (uid.indexOf(CONFIG.EXCLUDE_UID_PREFIXES[i]) === 0) return true;
  }
  return false;
}

function normalizeText_(text) {
  return (text || '').replace(/\r\n/g, '\n').trim();
}

function addDays_(date, days) {
  const result = new Date(date.getTime());
  result.setDate(result.getDate() + days);
  return result;
}

function getScriptTimeZone_(fallbackTz) {
  try {
    if (typeof Session !== 'undefined' && Session.getScriptTimeZone) {
      return Session.getScriptTimeZone() || fallbackTz;
    }
  } catch (e) {
  }
  return fallbackTz;
}

function withRetry_(fn, label) {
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
