import {ageAt,MINIMUM_AGE} from '@yotrip/contracts';
import {assert} from './security.js';

export function requireAdult(birthDate:unknown):asserts birthDate is string {
 const age=typeof birthDate==='string'?ageAt(birthDate):null;
 assert(age!==null,400,'INVALID_BIRTH_DATE','Enter a valid date of birth');
 assert(age>=MINIMUM_AGE,403,'AGE_RESTRICTED','You must be at least 18');
}

// pg represents DATE as local midnight, while row_to_json returns YYYY-MM-DD.
export function accountAge(value:Date|string|null|undefined){
 if(!value)return null;
 if(typeof value==='string')return ageAt(value);
 const day=[String(value.getFullYear()).padStart(4,'0'),String(value.getMonth()+1).padStart(2,'0'),String(value.getDate()).padStart(2,'0')];
 return ageAt(day.join('-'));
}
