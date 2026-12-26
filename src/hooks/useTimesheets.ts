import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOrganizations } from '../contexts/OrganizationContext';
import { byName, getOrgTeachers, getPeople } from '../services/organization.service';
import { getOrgWeeks, getTeacherWeeks, subscribeToTimekeeping } from '../services/timekeeping.service';
import type { OrgTeacher, Shift, TimeEntry, TimekeepingSettings } from '../types';
import { toPickable, type PickablePerson } from '../utils/peoplePicker';
import { todayIn } from '../utils/timekeeping';
import { timesheetRows } from '../utils/timesheet';
import { rangeWeeks, readChosenOnly, rowsInRange, type DateRange, type ExportPerson } from '../utils/timesheetExport';

function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

const fullName = (t: OrgTeacher) => `${t.firstName} ${t.lastName}`;

/**
 * The selected organization's timesheets for any people and dates: what Export
 * Timesheet and Reports are both made from. Weeks are read once, by `load`.
 */
export function useTimesheets(
  /** Called with what to tell the person when the people or settings don't load. */
  onError: (message: string) => void,
  /** Opened from this person's week: choosable even if they're no longer in a class. */
  opened?: { teacherId?: string; name?: string }
) {
  const { selectedOrg } = useOrganizations();
  const orgId = selectedOrg?.id;
  const teacherId = opened?.teacherId;
  const name = opened?.name;
  const [settings, setSettings] = useState<TimekeepingSettings | null>(null);
  // Loading a timesheet waits for these: without them every shift's location
  // would read "Location removed" and times would be in the phone's timezone.
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [teachers, setTeachers] = useState<OrgTeacher[] | null>(null);
  const [people, setPeople] = useState<PickablePerson[]>([]);

  useEffect(() => {
    if (!orgId) return;
    return subscribeToTimekeeping(
      orgId,
      (s) => {
        setSettings(s);
        setSettingsLoaded(true);
      },
      (err) => {
        console.error('Error loading timekeeping settings:', err);
        onError("Couldn't load timekeeping settings. Go back and try again.");
      }
    );
  }, [orgId, onError]);

  // Reloaded when the organization's admins change; who is chosen is kept.
  const memberKey = (selectedOrg?.memberUserIds ?? []).join(',');
  useEffect(() => {
    if (!orgId) return;
    let cancelled = false;
    getOrgTeachers(orgId, memberKey ? memberKey.split(',') : [])
      .then((all) => {
        if (cancelled) return;
        const sorted = [...all].sort(byName);
        setTeachers(sorted);
        const list = sorted.map(toPickable);
        if (teacherId && !list.some((p) => p.uid === teacherId)) {
          list.push({ uid: teacherId, name: name || 'Former member' });
          list.sort((a, b) => a.name.localeCompare(b.name));
        }
        setPeople(list);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Error loading organization teachers:', err);
        setTeachers([]);
        onError("Couldn't load the people in this organization.");
      });
    return () => {
      cancelled = true;
    };
  }, [orgId, memberKey, teacherId, name, onError]);

  const timezone = settings?.timezone ?? deviceTimezone();
  const locationNames = useMemo(
    () => new Map((settings?.locations ?? []).map((l) => [l.id, l.name])),
    [settings?.locations]
  );

  /**
   * Everyone with shifts in these dates (`chosen` null), or the people chosen,
   * listed even with nothing to show. By name.
   */
  const load = useCallback(
    async (range: DateRange, chosen: string[] | null, now: number): Promise<ExportPerson[]> => {
      if (!orgId) return [];
      const weeks = rangeWeeks(range);
      const { schedules, entries } =
        chosen && readChosenOnly(chosen.length, people.length)
          ? await getTeacherWeeks(orgId, chosen, weeks)
          : await getOrgWeeks(orgId, weeks);
      const shiftsBy = new Map<string, Shift[]>();
      for (const s of schedules) shiftsBy.set(s.teacherId, [...(shiftsBy.get(s.teacherId) ?? []), ...s.shifts]);
      const entriesBy = new Map<string, TimeEntry[]>();
      for (const e of entries) entriesBy.set(e.teacherId, [...(entriesBy.get(e.teacherId) ?? []), e]);

      // Everyone also takes in whoever has shifts or hours in these dates but
      // isn't in the list any more (they left a class or the organization).
      const uids = chosen ?? [...new Set([...people.map((p) => p.uid), ...shiftsBy.keys(), ...entriesBy.keys()])];
      const known = new Map((teachers ?? []).map((t) => [t.uid, t]));
      const missing = uids.filter((uid) => !known.has(uid));
      if (missing.length) (await getPeople(orgId, missing)).forEach((t) => known.set(t.uid, t));

      return uids
        .map((uid) => {
          const t = known.get(uid);
          return {
            teacher: { uid, name: t ? fullName(t) : 'Former member', email: t?.email ?? '' },
            rows: rowsInRange(
              timesheetRows(shiftsBy.get(uid) ?? [], entriesBy.get(uid) ?? [], locationNames, timezone, now),
              range
            ),
          };
        })
        .filter((p) => chosen !== null || p.rows.length > 0)
        .sort((a, b) => a.teacher.name.localeCompare(b.teacher.name));
    },
    [orgId, people, teachers, locationNames, timezone]
  );

  return {
    orgName: selectedOrg?.name ?? '',
    people,
    peopleLoaded: teachers !== null,
    /** The people and settings are in: `load` can be called. */
    ready: teachers !== null && settingsLoaded,
    timezone,
    /** Today at the organization. */
    today: todayIn(settings?.timezone),
    load,
  };
}
