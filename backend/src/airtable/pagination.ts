import { AirtableListResponse } from './types.js';

type FetchPage<T> = (offset?: string) => Promise<AirtableListResponse<T>>;

type PaginationResult<T> = {
  items: T[];
  pages: number;
};

const MAX_PAGES = 10_000;

export async function fetchAllPages<T>(
  fetchPage: FetchPage<T>,
): Promise<PaginationResult<T>> {
  const items: T[] = [];
  let offset: string | undefined;
  let pageCount = 0;

  do {
    if (pageCount >= MAX_PAGES) {
      throw new Error('Pagination aborted because page limit was exceeded.');
    }

    const page = await fetchPage(offset);
    items.push(...page.records);
    offset = page.offset;
    pageCount += 1;
  } while (offset);

  return { items, pages: pageCount };
}
