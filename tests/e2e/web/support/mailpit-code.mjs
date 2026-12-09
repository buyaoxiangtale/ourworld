import {setTimeout as sleep} from 'node:timers/promises';

export async function mailpitCode(email,purpose,{base=process.env.TEST_MAILPIT_URL||'http://127.0.0.1:8025',after}={}){
 const request=async path=>{
  const response=await fetch(new URL(path,base),{signal:AbortSignal.timeout(5000)});
  if(!response.ok)throw new Error(`Mailpit returned ${response.status}`);
  return response.json();
 };
 for(let attempt=0;attempt<35;attempt++){
  const {messages}=await request('/api/v1/messages');
  const summary=messages.find(item=>item.To?.some(to=>to.Address===email)&&item.Subject.includes(purpose)&&(!after||Date.parse(item.Created)>=after));
  if(summary){
   const message=await request('/api/v1/message/'+encodeURIComponent(summary.ID));
   const code=message.Text.match(/Code: (\d{6})/)?.[1];
   if(code)return code;
  }
  await sleep(400);
 }
 throw new Error(`No ${purpose} code arrived in the test inbox`);
}
