export const MINIMUM_AGE = 18;

// Compare calendar dates at a single UTC cutoff. A leap-day birthday falls on
// March 1 in non-leap years. Never coerce a missing or impossible date.
export function ageAt(birthDate:string, now=new Date()):number|null {
 if(!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)||birthDate.startsWith('0000'))return null;
 const date=new Date(birthDate+'T00:00:00Z');
 if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==birthDate)return null;
 const today=now.toISOString().slice(0,10);
 if(birthDate>today)return null;
 return now.getUTCFullYear()-date.getUTCFullYear()-Number(today.slice(5)<birthDate.slice(5));
}
