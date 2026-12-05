import type {Localized} from '@yotrip/contracts';
import type {PoolClient} from 'pg';
import {cityLocalIds} from './city-local-personas.js';
import {cityLocalSignature} from './city-local-settings.js';

export const namedDemoSignatures:Record<string,string>={
 'demo-admin':'用照片和一杯咖啡记住每座城。',
 'demo-local':'De ruelle en ruelle, entre deux cafés.',
 'demo-traveler':'逛旧书店，走小路，把时间留给偶遇。',
 'demo-guide-paris':'Courtyards, little galleries and a coffee between walks.',
 'demo-guide-tokyo':'Bookshop shelves, quiet gardens and the details in between.',
 'demo-guide-shanghai':'从梧桐街巷走到小吃摊，顺手拍下上海的日常。',
 'demo-guide-lisbon':'Looking for slanting light on Lisbon’s tiled streets.',
 'demo-guide-rio':'A little samba, a walk by the sea, and time for both.',
 'demo-traveler-lin':'第一次到日本，想慢慢看街角的设计。',
 'demo-traveler-anna':'Following the river with a camera and a soft spot for old buildings.',
 'demo-traveler-oliver':'A good park bench is part of the itinerary.',
 'demo-guide-berlin':'Berlin through street photos, postwar buildings and a late-night beat.',
 'demo-guide-seoul':'I remember Seoul by its market snacks and quiet hanok lanes.',
 'demo-guide-rome':'I look up at the cornices and stop for gelato.',
 'demo-guide-cape-town':'A coastal trail, a camera and a story about the city.',
 'demo-guide-cairo':'Reading Cairo in carved doorways and the light on the Nile.',
 'demo-guide-bangkok':'Small bites by the water and time to watch the makers at work.',
 'demo-traveler-marco':'A first look at Spain, one market stall and one doorway at a time.',
 'demo-traveler-yuki':'I like to leave a museum with a book and nowhere urgent to be.',
 'demo-agency-jinghua':'从皇家旧城走到当代展厅，读懂一座城的两面。',
 'demo-agency-atlas':'Small groups, museum afternoons and walks through favourite books.',
};

const loadSignatures=[
 'A camera, a coffee and a new street to try.',
 'I take the long way to the neighbourhood café.',
 'Saving the afternoon light, one street photo at a time.',
 'My favourite city walks rarely follow a straight line.',
 'I make time for the small cafés between landmarks.',
 'Watching the same street change with the light.',
 'Slow walks leave more room for good photographs.',
 'My city map is mostly coffee stops and good street corners.',
];

type SeedCity={id:string;country:string;name:Localized};
export const demoSignatureCitiesSql="SELECT id, country, name FROM places WHERE kind='city'";

export function demoSignatureRows(cities:SeedCity[]) {
 const locals=cities.flatMap(city=>cityLocalIds(city.id).map((id,index)=>
  ({id,city_id:city.id,signature:cityLocalSignature(city,index)})));
 const named=Object.entries(namedDemoSignatures).map(([id,signature])=>({id,signature}));
 const load=Array.from({length:1000},(_,index)=>({
  id:`load-${String(index).padStart(4,'0')}`,signature:loadSignatures[index%loadSignatures.length],
 }));
 return [...locals,...named,...load];
}

export const updateDemoSignaturesSql=`
 UPDATE users AS u SET signature = source.signature
 FROM jsonb_to_recordset($1::jsonb) AS source(id text, city_id text, signature text)
 WHERE u.id = source.id AND u.active AND u.signature ~ '^[[:space:]]*$'
   AND (source.city_id IS NULL OR (u.email = u.id AND u.city_ids = ARRAY[source.city_id]))`;

export async function fillDemoSignatures(c:PoolClient) {
 const {rows}=await c.query<SeedCity>(demoSignatureCitiesSql);
 await c.query(updateDemoSignaturesSql,[JSON.stringify(demoSignatureRows(rows))]);
}
