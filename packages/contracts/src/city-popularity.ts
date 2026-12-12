// Editorial order for browsing a country. Sources and update policy: docs/product/city-popularity.md.
// Keep the catalogue seed order independent of these recommendations.
const byCountry = new Map<string, readonly string[]>([
  ['france', ['paris', 'nice', 'marseille', 'lyon', 'bordeaux']],
  ['japan', ['tokyo', 'osaka', 'kyoto', 'fukuoka', 'sapporo']],
  ['china', [
    'beijing', 'shanghai', 'chengdu', 'hong-kong', 'guangzhou', 'chongqing',
    'hangzhou', 'xian', 'macao', 'shenzhen', 'nanjing', 'qingdao', 'wuhan',
    'changsha', 'suzhou', 'tianjin', 'shenyang',
  ]],
  ['usa', ['new-york', 'los-angeles', 'san-francisco', 'chicago', 'boston', 'seattle']],
  ['uk', ['london', 'edinburgh', 'manchester', 'bristol', 'oxford', 'bath']],
  ['italy', ['rome', 'milan', 'venice', 'florence', 'naples']],
  ['spain', ['madrid', 'barcelona', 'seville', 'valencia', 'granada']],
  ['australia', ['sydney', 'melbourne', 'brisbane', 'perth', 'adelaide']],
  ['thailand', ['bangkok', 'phuket', 'chiang-mai', 'krabi', 'hua-hin']],
  ['canada', ['toronto', 'vancouver', 'montreal', 'quebec', 'victoria']],
  ['germany', ['berlin', 'munich', 'frankfurt']],
  ['south-korea', ['seoul', 'busan']],
  ['singapore', ['singapore']],
  ['new-zealand', ['auckland', 'queenstown']],
  ['brazil', ['rio-de-janeiro', 'sao-paulo']],
  ['egypt', ['cairo', 'luxor']],
  ['south-africa', ['cape-town', 'johannesburg']],
  ['portugal', ['lisbon', 'porto']],
  ['malaysia', ['kuala-lumpur', 'george-town']],
  ['vietnam', ['ho-chi-minh-city', 'hanoi']],
  ['netherlands', ['amsterdam']],
  ['mexico', ['mexico-city']],
]);

export function cityPopularityOrder(countryId: string): string[] {
  if (!countryId.startsWith('country-')) return [];
  return (byCountry.get(countryId.slice('country-'.length)) ?? []).map(slug => 'city-' + slug);
}
