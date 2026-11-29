export type OverviewLabel = {
  kind: 'continent' | 'ocean' | 'overview-country';
  lat: number;
  lng: number;
  zh: string;
  en: string;
};

const anchors = [
  ['continent', 55, 80, '亚洲', 'Asia'],
  ['continent', 53, 18, '欧洲', 'Europe'],
  ['continent', 3, 21, '非洲', 'Africa'],
  ['continent', 57, -116, '北美洲', 'North America'],
  ['continent', -21, -59, '南美洲', 'South America'],
  ['continent', -24, 134, '大洋洲', 'Oceania'],
  ['continent', -83, 18, '南极洲', 'Antarctica'],
  ['ocean', 79, 105, '北冰洋', 'Arctic Ocean'],
  ['ocean', 13, 144, '太平洋', 'Pacific Ocean'],
  ['ocean', -18, 79, '印度洋', 'Indian Ocean'],
  ['ocean', 3, -32, '大西洋', 'Atlantic Ocean'],
  ['ocean', -61, 54, '南冰洋', 'Southern Ocean'],
  ['overview-country', 34, 102, '中国', 'China'],
  ['overview-country', 20, 78, '印度', 'India'],
  ['overview-country', 39, -101, '美国', 'United States'],
  ['overview-country', -9, -53, '巴西', 'Brazil'],
  ['overview-country', 61, 109, '俄罗斯', 'Russia'],
  ['overview-country', 61, -92, '加拿大', 'Canada'],
] as const;

export const overviewLabels: OverviewLabel[] = anchors.map(([kind, lat, lng, zh, en]) => ({kind, lat, lng, zh, en}));
