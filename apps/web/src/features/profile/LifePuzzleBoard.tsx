import {useEffect, useId, useRef, useState, type RefObject} from 'react';
import {Star} from 'lucide-react';
import {useApp} from '../../context';
import {pieceOutline, tileSize, type PuzzleCrop, type PuzzlePiece} from './life-puzzle';

const imageBox = 440;
const bound = (value: number) => Math.max(-100, Math.min(100, value));

function PuzzleImage({piece, thumbnail, x, y, tileAspect, dragTravel}: {
 piece: PuzzlePiece; thumbnail?:string; x: number; y: number; tileAspect: number; dragTravel: (x: number, y: number) => void;
}) {
 const [size, setSize] = useState<{width: number; height: number}>();
 const [failedThumbnail,setFailedThumbnail]=useState<string>();
 const preview=thumbnail!==failedThumbnail?thumbnail:undefined;
 const src=preview||piece.photo;
 useEffect(() => {
  const image = new Image();
  image.onload = () => setSize({width: image.naturalWidth, height: image.naturalHeight});
  if(preview)image.onerror=()=>setFailedThumbnail(preview);
  image.src = src;
  return () => { image.onload = image.onerror = null; };
 }, [src,preview]);
 const scale = size ? imageBox * piece.zoom * Math.max(tileAspect / size.width, 1 / size.height) : piece.zoom;
 const width = size ? size.width * scale / tileAspect : imageBox * scale;
 const height = size ? size.height * scale : imageBox * scale;
 const travelX = Math.max(0, width - imageBox) / 2, travelY = Math.max(0, height - imageBox) / 2;
 useEffect(() => { dragTravel(travelX, travelY); }, [dragTravel, travelX, travelY]);
 return <image href={src} width={width} height={height}
  x={x + tileSize / 2 - width / 2 + piece.panX / 100 * travelX}
  y={y + tileSize / 2 - height / 2 + piece.panY / 100 * travelY}
  preserveAspectRatio={size ? 'none' : 'xMidYMid slice'}/>;
}

export function LifePuzzleBoard({pieces, photoPreviews, lazyPhotos, selected, select, preview, adjust, scrollContainer}: {
 pieces: PuzzlePiece[];
 photoPreviews?: Record<string,string>;
 lazyPhotos?: boolean;
 selected?: number;
 select?: (index: number) => void;
 preview?: (index: number, trigger: SVGPathElement) => void;
 adjust?: (crop: Partial<PuzzleCrop>) => void;
 scrollContainer: RefObject<HTMLDivElement | null>;
}) {
 const {t} = useApp();
 const seed = useId();
 const viewport = useRef<HTMLDivElement>(null);
 const travel = useRef(new Map<string, [number, number]>());
 const drag = useRef<{id: number; x: number; y: number; panX: number; panY: number; moved: boolean} | null>(null);
 const [tileAspect, setTileAspect] = useState(1);
 const [visibleTiles,setVisibleTiles]=useState<Set<number>>(()=>new Set());
 const deferPhotos=!!lazyPhotos&&!select&&typeof IntersectionObserver!=='undefined';
 const slots = pieces.length + Number(Boolean(select));
 const columns = Math.ceil(slots / 2), rows = slots === 1 ? 1 : 2;
 const canScroll = columns > 1;
 const move = (direction: number) => {
  const element = viewport.current;
  if (!element) return;
  scrollContainer.current?.scrollBy({left: direction * element.clientWidth,
   behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
 };

 useEffect(()=>{
  const element=viewport.current;
  if(!element||!deferPhotos)return;
  // Observe the outlines so cropped images stay unloaded until their tiles approach the viewport.
  const observer=new IntersectionObserver(entries=>{
   const entered=entries.filter(entry=>entry.isIntersecting);
   if(!entered.length)return;
   for(const entry of entered)observer.unobserve(entry.target);
   setVisibleTiles(current=>new Set([...current,...entered.map(entry=>Number(entry.target.getAttribute('data-puzzle-photo')))]));
  },{rootMargin:'96px 0px'});
  for(const tile of element.querySelectorAll('[data-puzzle-photo]'))observer.observe(tile);
  return ()=>observer.disconnect();
 },[deferPhotos,slots]);

 useEffect(() => {
  const element = viewport.current;
  const scroller = scrollContainer.current;
  if (!element || !scroller) return;
  const measure = () => {
   if (element.clientWidth && element.clientHeight)
    setTileAspect(element.clientWidth * rows / element.clientHeight);
  };
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(element);
  const wheel = (event: WheelEvent) => {
   if (event.deltaX || !canScroll) return;
   const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? scroller.clientWidth : 1);
   const before = scroller.scrollLeft;
   scroller.scrollLeft += delta;
   if (scroller.scrollLeft !== before) event.preventDefault();
  };
  element.addEventListener('wheel', wheel, {passive: false});
  return () => { observer.disconnect(); element.removeEventListener('wheel', wheel); };
 }, [canScroll, slots, rows, scrollContainer]);

 useEffect(() => {
  const element = viewport.current;
  const scroller = scrollContainer.current;
  if (!element || !scroller || selected === undefined || !canScroll) return;
  const stride = element.clientWidth;
  const boardStart = element.getBoundingClientRect().left - scroller.getBoundingClientRect().left - scroller.clientLeft + scroller.scrollLeft;
  const start = boardStart + Math.floor(selected / 2) * stride;
  if (scroller.scrollLeft > start) scroller.scrollLeft = start;
  else if (scroller.scrollLeft + scroller.clientWidth < start + stride) scroller.scrollLeft = start + stride - scroller.clientWidth;
 }, [selected, slots, canScroll, scrollContainer]);

 if (!slots) return null;
 const tiles = Array.from({length: slots}, (_, index) => ({piece: pieces[index], index,
  x: Math.floor(index / 2) * tileSize, y: (index % 2) * tileSize, outline: pieceOutline(index, slots)}));
 const cardTile=tiles.find(({piece})=>piece?.showOnCard);
 const activate = (index: number, trigger: SVGPathElement) => {
  if (select) select(index);
  else preview?.(index, trigger);
 };
 return <div className="life-puzzle-board">
  <div ref={viewport} className="life-puzzle-viewport" role="group" aria-label={t('生活拼图','Life puzzle')}
   onKeyDown={event=>{
    if (!canScroll || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();move(event.key === 'ArrowLeft' ? -1 : 1);
   }}>
   <svg className="life-puzzle-svg" style={{width: `${columns * 100}%`}}
    viewBox={`0 0 ${columns * tileSize} ${rows * tileSize}`}
    preserveAspectRatio="none">
    <defs>{tiles.map(({outline,index})=><clipPath key={index} id={`${seed}-${index}`}><path d={outline}/></clipPath>)}</defs>
    <g pointerEvents="none">{tiles.map(({piece,index,x,y,outline})=><g key={index}>
     <g clipPath={`url(#${seed}-${index})`}>
      <path d={outline} className="life-puzzle-fill" data-puzzle-photo={piece&&deferPhotos?index:undefined}/>
      {piece ? (!deferPhotos||visibleTiles.has(index))&&<PuzzleImage key={piece.photo} piece={piece} thumbnail={photoPreviews?.[piece.photo]}
       x={x} y={y} tileAspect={tileAspect} dragTravel={(dx,dy)=>travel.current.set(piece.id,[dx,dy])}/>
       : <text className="life-puzzle-plus" transform={`translate(${x+tileSize/2} ${y+tileSize/2}) scale(${1/tileAspect} 1)`} dy=".32em" textAnchor="middle">+</text>}
     </g>
    </g>)}</g>
    <g pointerEvents="none">
     {tiles.map(({outline,index})=><path key={index} d={outline} className="life-puzzle-outline"/>)}
     {selected!==undefined&&tiles[selected]&&<path d={tiles[selected].outline} className="life-puzzle-outline is-selected"/>}
    </g>
    {cardTile&&<g className="life-puzzle-card-badge" pointerEvents="none" aria-hidden="true"
     transform={`translate(${cardTile.x+20} ${cardTile.y+20}) scale(${1/tileAspect} 1)`}>
     <circle cx={27} cy={27} r={27}/>
     <Star x={11} y={11} size={32}/>
    </g>}
    {(select||preview) && <g>{tiles.map(({piece,outline,index})=><path key={index} d={outline} className="life-puzzle-hit"
     role="button" tabIndex={0} aria-pressed={adjust && piece ? selected===index : undefined}
     aria-haspopup={preview?'dialog':undefined}
     aria-description={cardTile?.index===index?t('卡片展示图','Card photo'):undefined}
     aria-label={preview ? t(`查看第 ${index+1} 张拼图原图`,`View original puzzle photo ${index+1}`)
      : piece ? t(`编辑第 ${index+1} 块拼图`,`Edit piece ${index+1}`) : t('添加拼图照片','Add a puzzle photo')}
     onClick={event=>{const moved=drag.current?.moved;drag.current=null;if(!moved)activate(index,event.currentTarget);}}
     onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();activate(index,event.currentTarget);}}}
     onPointerDown={event=>{
      if (!adjust || !piece || event.pointerType==='touch' || event.button!==0) return;
      if (index!==selected) select?.(index);
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current={id:event.pointerId,x:event.clientX,y:event.clientY,panX:piece.panX,panY:piece.panY,moved:false};
     }}
     onPointerMove={event=>{
      const gesture=drag.current;
      if(!gesture || gesture.id!==event.pointerId || !adjust || !piece) return;
      const element=viewport.current;
      const distance=travel.current.get(piece.id);
      if(!element || !distance) return;
      const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y;
      if(!gesture.moved&&Math.abs(dx)+Math.abs(dy)<4)return;
      gesture.moved=true;
      const unitsX=tileSize/element.clientWidth;
      const unitsY=rows*tileSize/element.clientHeight;
      adjust({panX:distance[0] ? bound(gesture.panX+dx*unitsX/distance[0]*100) : 0,
       panY:distance[1] ? bound(gesture.panY+dy*unitsY/distance[1]*100) : 0});
     }}
     onPointerUp={()=>{
      const gesture=drag.current;
      if(gesture)window.setTimeout(()=>{if(drag.current===gesture)drag.current=null;},0);
     }}
     onPointerCancel={()=>{drag.current=null;}}/>)}</g>}
   </svg>
  </div>
 </div>;
}
