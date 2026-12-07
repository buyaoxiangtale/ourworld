import type {ProfileBlock,ProfileLayout} from './index.js';

type PuzzleTile = {id?:string;title?:string;caption?:string;zoom?:number;panX?:number;panY?:number;showOnCard?:true};

export const isLifePuzzleBlock=(block:ProfileBlock)=>(
 block.type==='gallery'&&(block.id==='life-puzzle'||block.id.startsWith('life-puzzle-'))
);

export function readLifePuzzleTiles(content?:string):PuzzleTile[] {
 if(!content)return [];
 try {
  const tiles:unknown=JSON.parse(content);
  return Array.isArray(tiles)?tiles:[];
 } catch {
  return [];
 }
}

export function profileCardPhoto(layout:ProfileLayout|null|undefined):string|undefined {
 for(const block of layout?.blocks??[]){
  if(!isLifePuzzleBlock(block)||!block.refs?.length)continue;
  const tiles=readLifePuzzleTiles(block.content);
  const photo=block.refs.find((ref,index)=>ref&&tiles[index]?.showOnCard===true);
  if(photo)return photo;
 }
}
