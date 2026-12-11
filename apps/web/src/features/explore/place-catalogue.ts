import type { Place } from '@yotrip/contracts';
import { ApiError, api } from '../../api';

type CataloguePage = { items: Place[]; nextOffset?: number | null };

export async function loadPlaceCatalogue(kind: 'city' | 'country'): Promise<Place[]> {
  const places = new Map<string, Place>();
  let offset = 0;

  while (true) {
    const page = await api<CataloguePage>(`/places?kind=${kind}&limit=250&offset=${offset}`);
    for (const place of page.items) {
      if (place.kind === kind) places.set(place.id, place);
    }
    if (page.nextOffset == null) return [...places.values()];
    if (!Number.isInteger(page.nextOffset) || page.nextOffset <= offset) {
      throw new ApiError(502, 'REQUEST_FAILED', 'Invalid catalogue pagination');
    }
    offset = page.nextOffset;
  }
}
