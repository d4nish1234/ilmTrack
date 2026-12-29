import {
  DocumentData,
  Query,
  QueryDocumentSnapshot,
  getDocs,
  limit,
  query,
  startAfter,
} from 'firebase/firestore';

export interface PaginatedResult<T> {
  data: T[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

/**
 * One page of an ordered query. Firestore does the ordering and the limit, so
 * a page costs a page, however long the history is. Asks for one more than it
 * returns, to know whether there is another page.
 */
export async function getPage<T>(
  ordered: Query<DocumentData>,
  pageSize: number,
  lastDoc?: QueryDocumentSnapshot<DocumentData> | null
): Promise<PaginatedResult<T>> {
  const snapshot = await getDocs(
    query(ordered, ...(lastDoc ? [startAfter(lastDoc)] : []), limit(pageSize + 1))
  );
  const page = snapshot.docs.slice(0, pageSize);
  return {
    data: page.map((d) => ({ id: d.id, ...d.data() }) as T),
    lastDoc: page[page.length - 1] ?? null,
    hasMore: snapshot.docs.length > pageSize,
  };
}
