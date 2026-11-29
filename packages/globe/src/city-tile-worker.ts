import {decodeCityTile,type DecodeRequest,type DecodeResult} from './city-tile';

const channel=self as unknown as Pick<Worker,'onmessage'|'postMessage'>;
channel.onmessage=(event:MessageEvent<DecodeRequest>)=>{
 const {id,bytes,tile,radius}=event.data;
 try{
  const data=decodeCityTile(bytes,tile,radius);
  channel.postMessage({id,data} satisfies DecodeResult,Object.values(data.geometry).map(vertices=>vertices.buffer));
 }catch{
  channel.postMessage({id} satisfies DecodeResult);
 }
};
