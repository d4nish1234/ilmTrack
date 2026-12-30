import { useCallback, useEffect, useMemo, useState } from 'react';
import { DocumentData, QueryDocumentSnapshot, doc, getDoc } from 'firebase/firestore';
import { firestore } from '../config/firebase';
import { useAuth } from '../contexts/AuthContext';
import { useChildFilter } from '../contexts/ChildFilterContext';
import type { PaginatedResult } from '../services/paging';
import type { Student } from '../types';
import { studentIdsOfChild, uniqueChildrenOf } from '../utils/children';

const PAGE_SIZE = 10;

type Cursor = QueryDocumentSnapshot<DocumentData> | null;

interface Loaded<T> extends PaginatedResult<T> {
  /** Which records these are: the period, and the chosen child's student ids ('' for all). */
  key: string;
  period: string;
  failed: boolean;
}

/**
 * A parent's homework or attendance, a page at a time, for all their children
 * or the one chosen. The database does the filtering: hiding the others here
 * would only look through the pages loaded so far. `getPage` must be stable (a
 * service function, or a useCallback). Attendance shows a month at a time: its
 * `period` is that month, and `getPage` returns all of it at once.
 */
export function useParentRecords<T extends { id: string; studentId: string }>(
  getPage: (uid: string, pageSize: number, lastDoc: Cursor, studentIds: string[] | null) => Promise<PaginatedResult<T>>,
  period = ''
) {
  const { user, checkForNewInvites } = useAuth();
  const { selectedChildId, setSelectedChildId } = useChildFilter();
  const [students, setStudents] = useState<Student[] | null>(null);
  const [page, setPage] = useState<Loaded<T> | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const uid = user?.uid;
  const linkedIds = user?.studentIds;
  const hasStudents = !!linkedIds?.length;

  const children = useMemo(() => uniqueChildrenOf(students ?? []), [students]);
  const childIds = useMemo(() => studentIdsOfChild(students ?? [], selectedChildId), [students, selectedChildId]);
  const key = `${period}|${childIds?.join() ?? ''}`;

  const fetchStudents = useCallback(async () => {
    const docs = await Promise.all(
      (linkedIds ?? []).map((id) => getDoc(doc(firestore, 'students', id)).catch(() => null))
    );
    return docs.filter((d) => d?.exists()).map((d) => ({ id: d!.id, ...d!.data() }) as Student);
  }, [linkedIds]);

  useEffect(() => {
    let current = true;
    fetchStudents().then((list) => {
      if (current) setStudents(list);
    });
    return () => { current = false; };
  }, [fetchStudents]);

  // The first page: again for another child, and after a refresh (a new `students`).
  useEffect(() => {
    if (!uid || !students) return;
    let current = true;
    const load = async () => {
      try {
        const result = hasStudents
          ? await getPage(uid, PAGE_SIZE, null, childIds)
          : { data: [], lastDoc: null, hasMore: false };
        if (current) setPage({ ...result, key, period, failed: false });
      } catch (error) {
        console.error('Error fetching records:', error);
        if (!current) return;
        setPage((shown) =>
          shown?.key === key
            ? { ...shown, failed: true }
            : { data: [], lastDoc: null, hasMore: false, key, period, failed: true }
        );
      } finally {
        if (current) setRefreshing(false);
      }
    };
    load();
    return () => { current = false; };
  }, [uid, hasStudents, students, childIds, key, period, getPage]);

  const loadMore = async () => {
    if (!uid || !page || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await getPage(uid, PAGE_SIZE, page.lastDoc, childIds);
      // Dropped if another child was chosen, or the list refreshed, meanwhile.
      setPage((shown) =>
        shown === page ? { ...next, data: [...page.data, ...next.data], key, period, failed: false } : shown
      );
    } catch (error) {
      console.error('Error fetching more records:', error);
      setPage((shown) => (shown === page ? { ...page, failed: true } : shown));
    } finally {
      setLoadingMore(false);
    }
  };

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      // Links any newly invited child first
      await checkForNewInvites();
      setStudents(await fetchStudents());
    } catch (error) {
      console.error('Error refreshing:', error);
      setRefreshing(false);
    }
  }, [checkForNewInvites, fetchStudents]);

  // Just switched: show what is already here for that child until theirs
  // arrive. Another month's records are no use.
  const switching = page !== null && page.key !== key;
  const records = page?.period === period ? page.data : [];

  return {
    children,
    selectedChildId: childIds ? selectedChildId : null,
    setSelectedChildId,
    hasStudents,
    records: switching && childIds ? records.filter((r) => childIds.includes(r.studentId)) : records,
    loading: page === null,
    switching,
    failed: !switching && !!page?.failed,
    hasMore: !switching && !!page?.hasMore,
    loadMore,
    loadingMore,
    refresh,
    refreshing,
    studentName: (studentId: string) => {
      const student = students?.find((s) => s.id === studentId);
      return student ? `${student.firstName} ${student.lastName}` : 'Unknown';
    },
  };
}
