import { cityPopularityOrder, type Place } from '@yotrip/contracts';
import { ApiError, api } from '../../api';

type CataloguePage = { items: Place[]; nextOffset?: number | null };

export async function loadPlaceCatalogue(kind: 'city' | 'country', parentId?: string): Promise<Place[]> {
  const places = new Map<string, Place>();
  const parent = parentId ? '&parentId=' + encodeURIComponent(parentId) : '';
  let offset = 0;

  while (true) {
    const page = await api<CataloguePage>(`/places?kind=${kind}${parent}&limit=250&offset=${offset}`);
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

export async function loadCountryCities(countryId?:string) {
 if(!countryId)return [];
 const items=await loadPlaceCatalogue('city',countryId);
 // The web client can roll out before the API starts returning ranked results.
 const rank=new Map(cityPopularityOrder(countryId).map((id,i)=>[id,i]));
 return items.sort((a,b)=>(rank.get(a.id)??rank.size)-(rank.get(b.id)??rank.size));
}
