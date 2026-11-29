import Globe from 'globe.gl';
import { geoArea, geoCentroid, geoContains } from 'd3-geo';
import { DoubleSide, MeshBasicMaterial, NoToneMapping, SRGBColorSpace, type PerspectiveCamera } from 'three';
import { createEarthAppearance } from './earth-material';
import { theme } from './theme';
import { atlas,countries } from './atlas';
import { createMapOutlines } from './map-outlines';
import { overviewLabels, type OverviewLabel } from './overview-labels';
import type { Feature, Geometry,MultiPolygon,Polygon } from 'geojson';
import type {CityLabel} from './city-detail';
import type { Place, GlobeCommand, GlobeEvent } from '@ourworld/contracts';

declare global { interface Window { OurworldGlobe:{receive:(command:GlobeCommand)=>void;readonly ready:boolean}; AndroidBridge?:{postMessage:(value:string)=>void}; AndroidGlobe?:{postMessage:(value:string)=>void}; webkit?:{messageHandlers?:{ourworldGlobe?:{postMessage:(value:unknown)=>void};globe?:{postMessage:(value:unknown)=>void}}} } }

const host=document.getElementById('globe')!;
let places:Place[]=[];
let active=true;
let untouched=true;
let cameraTimer:number|undefined;
// The search pin sits above the highlighted country plate.
const countryMarkerAltitude=.02;
const emit=(event:GlobeEvent['event'],data:Record<string,unknown>)=>{
  const message:GlobeEvent={bridgeVersion:1,event,data};
  if(window.parent!==window) window.parent.postMessage(message,window.location.origin==='null'?'*':window.location.origin);
  window.AndroidBridge?.postMessage(JSON.stringify(message));
  window.AndroidGlobe?.postMessage(JSON.stringify(message));
  window.webkit?.messageHandlers?.ourworldGlobe?.postMessage(message);
  window.webkit?.messageHandlers?.globe?.postMessage(message);
};
const clean=(s:string)=>s.toLowerCase().replace(/[^a-z]/g,'').replace('unitedstatesofamerica','unitedstates').replace('russianfederation','russia');
// Country plates derive from the shared focus tokens; the selected stroke lifts toward
// white so it stays readable against the brightened selected cap.
const towardWhite=(hex:string,amount:number)=>{const n=parseInt(hex.slice(1),16);const c=[0,1,2].map(i=>{const v=(n>>((2-i)*8))&255;return Math.round(v*(1-amount)+255*amount);});return `${c[0]},${c[1]},${c[2]}`;};
const plateCap={
  // The opaque Earth already hides the far side. Avoid a second draw for each translucent cap.
  selected:new MeshBasicMaterial({color:theme.focus,opacity:.45,transparent:true,side:DoubleSide,forceSinglePass:true}),
  base:new MeshBasicMaterial({color:theme.focusDeep,opacity:.12,transparent:true,side:DoubleSide,forceSinglePass:true}),
};
const plateSide={
  selected:new MeshBasicMaterial({color:theme.focus,opacity:.25,transparent:true}),
  base:new MeshBasicMaterial({color:theme.focusDeep,opacity:.1,transparent:true}),
};
const selectedStroke=`rgba(${towardWhite(theme.focus,.55)},.70)`;

function normalizeCityArea(area:Feature<Polygon|MultiPolygon>):Feature<Polygon|MultiPolygon>{
  // GeoJSON and the globe's spherical triangulator use opposite windings.
  const normalize=(coordinates:Polygon['coordinates'])=>
    geoArea({type:'Polygon',coordinates})>2*Math.PI?coordinates.map(ring=>[...ring].reverse()):coordinates;
  const geometry=area.geometry.type==='Polygon'
    ?{...area.geometry,coordinates:normalize(area.geometry.coordinates)}
    :{...area.geometry,coordinates:area.geometry.coordinates.map(normalize)};
  return {...area,geometry};
}

// Starlight backdrop: a deterministic deep-space canvas plus a few CSS-twinkling
// stars, painted before the globe mounts so the launch moment is already starlit.
const paintStars=()=>{
  const canvas=document.getElementById('stars') as HTMLCanvasElement|null;
  if(!canvas)return;
  const dpr=Math.min(window.devicePixelRatio||1,2);
  const width=window.innerWidth,height=window.innerHeight;
  canvas.width=Math.floor(width*dpr);canvas.height=Math.floor(height*dpr);
  canvas.style.width=`${width}px`;canvas.style.height=`${height}px`;
  const context=canvas.getContext('2d');if(!context)return;
  context.setTransform(dpr,0,0,dpr,0,0);
  const sky=context.createLinearGradient(0,0,0,height);
  sky.addColorStop(0,theme.space);sky.addColorStop(.55,theme.nebula);sky.addColorStop(1,theme.space);
  context.fillStyle=sky;context.fillRect(0,0,width,height);
  let seed=20261106;
  const next=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  const count=Math.max(90,Math.round(width*height/6500));
  context.fillStyle=theme.starSoft;
  for(let i=0;i<count;i++){const r=next()<.12?1.6:next()<.5?1.1:.7;context.globalAlpha=.22+next()*.55;context.beginPath();context.arc(next()*width,next()*height,r,0,7);context.fill();}
  const bright=Math.round(count*.08);
  context.fillStyle=theme.starBright;
  for(let i=0;i<bright;i++){const x=next()*width,y=next()*height;context.globalAlpha=.85;context.beginPath();context.arc(x,y,1.7,0,7);context.fill();context.globalAlpha=.25;context.fillRect(x-4,y-.4,8,.8);context.fillRect(x-.4,y-4,.8,8);}
  context.globalAlpha=1;
  const twinkle=document.getElementById('twinkle');
  if(twinkle&&!twinkle.childElementCount){for(let i=0;i<26;i++){const star=document.createElement('i');star.style.left=`${next()*100}%`;star.style.top=`${next()*100}%`;star.style.animationDelay=`${next()*5}s`;twinkle.appendChild(star);}}
};
// While the globe is inactive the twinkle layer is removed from composition
// entirely so a frozen frame stays byte-identical.
const setTwinkleVisible=(visible:boolean)=>{const twinkle=document.getElementById('twinkle');if(twinkle)twinkle.style.display=visible?'':'none';};
paintStars();

async function mount(){
  document.documentElement.style.background=theme.space;
  document.body.style.background=theme.space;
  document.getElementById('fallback')!.style.background=theme.space;
  const appearance=createEarthAppearance();
  let locatedPlace:Place|undefined;
  let cityLabelLocale:'zh'|'en'=navigator.language.toLowerCase().startsWith('zh')?'zh':'en';
  if(window.parent!==window){
    try{cityLabelLocale=localStorage.getItem('ourworld.locale')==='en'?'en':'zh';}catch{/* The host sends its locale once ready. */}
  }
  document.documentElement.lang=cityLabelLocale;
  type MapMarker=Place|CityLabel|OverviewLabel;
  let renderedLabels=new WeakMap<MapMarker,MapMarker>();
  let cityDetailEnabled=false;
  let cityDetail:ReturnType<typeof import('./city-detail').createCityDetail>|undefined;
  let loadingCityDetail=false;
  let cityLabels:CityLabel[]=[];
  const labelKinds=['country','capital','city','regional','water','peak','district','route','park'] as const;
  let labelBand=-1;
  const labelOpacityValues=labelKinds.map(()=>-1);
  let cityArea:Feature<Polygon|MultiPolygon>|undefined;
  // Use the same shallow offset for the map geometry, text and hit projections.
  const mapSurfaceAltitude=.0012;
  const markerAltitude=()=>cityDetailEnabled?mapSurfaceAltitude:countryMarkerAltitude;
  const cityCap=new MeshBasicMaterial({color:theme.mapArea,opacity:.25,transparent:true,depthWrite:false,side:DoubleSide,forceSinglePass:true});
  const emptyCitySide=new MeshBasicMaterial({visible:false});
  const detailCredits=document.getElementById('city-detail-credits')!;
  let gestureAltitude:number|undefined;
  const touchPointers=new Set<number>();
  const globe=new Globe(host,{animateIn:false})
    .backgroundColor('rgba(0,0,0,0)')
    .enablePointerInteraction(false)
    .globeImageUrl(new URL('textures/earth-day.jpg?v=4k',document.baseURI).href)
    .bumpImageUrl(new URL('textures/earth-topology.png',document.baseURI).href)
    .showAtmosphere(true).atmosphereColor(theme.atmosphere).atmosphereAltitude(.22)
    .globeCurvatureResolution(1.8)
    .pointsMerge(false).pointAltitude(countryMarkerAltitude).pointRadius(.85).pointColor(theme.accent)
    .pointLat((d:object)=>(d as Place).lat).pointLng((d:object)=>(d as Place).lng)
    .pointLabel((d:object)=>{const p=d as Place;return p.name[cityLabelLocale]||p.name.en||p.name.zh;})
    .htmlAltitude(markerAltitude).htmlTransitionDuration(0)
    .htmlElement((d:object)=>{
      const city=d as Place|CityLabel|OverviewLabel;
      const anchor=document.createElement('div');
      anchor.className='city-marker-anchor';
      if(!('id' in city)){
        const label=document.createElement('span');
        label.className='city-marker city-map-label';
        label.dataset.kind=city.kind;
        const overview=city.kind==='continent'||city.kind==='ocean'||city.kind==='overview-country';
        label.style.setProperty('--map-label-opacity',overview?'var(--overview-label-opacity,0)':`var(--map-label-${city.kind},0)`);
        if(overview)label.setAttribute('aria-hidden','true');
        label.textContent=city[cityLabelLocale];
        anchor.append(label);
        return anchor;
      }
      const button=document.createElement('button');
      button.type='button';
      button.className='city-marker';
      button.textContent=city.name[cityLabelLocale]||city.name.en;
      button.addEventListener('pointerdown',event=>event.stopPropagation());
      button.addEventListener('click',()=>{
        const place=locatedPlace?.id===city.id?locatedPlace:places.find(place=>place.id===city.id);
        if(active&&place)emit('placeSelected',{place});
      });
      anchor.append(button);
      return anchor;
    });
  // Country plates: the translucent cobalt layer from the reference design. Selection
  // lifts the plate instead of drawing an outline, so the hit area, the fill and the
  // side wall all change together.
  const BASE_ALTITUDE=.004, SELECTED_ALTITUDE=.014;
  let selectedCountryId:string|undefined;
  let focusedCountryId:string|undefined;
  let focusedCatalogCountryId:string|undefined;
  let focusedLocalPlace=false;
  let focusTimer:number|undefined;
  let pendingFocus:{lat:number;lng:number;altitude:number}|undefined;
  let mapDetail:ReturnType<typeof import('./map-detail').createMapDetail>|undefined;
  let buildMapDetail:typeof import('./map-detail').createMapDetail|undefined;
  let loadingMapDetail=false;
  let showingMapDetail=false;
  const outlineRadius=globe.getGlobeRadius()*(1+mapSurfaceAltitude);
  // Keep the bundled overview mesh independent of the translucent country plates.
  const overviewOutlines=createMapOutlines(atlas,outlineRadius,true);
  globe.scene().add(overviewOutlines);
  const isSelected=(d:object)=>selectedCountryId!==undefined&&String((d as Feature).id??'')===selectedCountryId;
  const paintCountries=()=>globe.polygonsData(cityArea?[...countries.features,cityArea]:countries.features)
    .polygonCapCurvatureResolution((d:object)=>d===cityArea?.3:5)
    .polygonAltitude((d:object)=>d===cityArea?mapSurfaceAltitude:isSelected(d)&&!showingMapDetail?SELECTED_ALTITUDE:BASE_ALTITUDE)
    .polygonCapMaterial((d:object)=>d===cityArea?cityCap:isSelected(d)?plateCap.selected:plateCap.base)
    .polygonSideMaterial((d:object)=>d===cityArea?emptyCitySide:isSelected(d)?plateSide.selected:plateSide.base)
    .polygonStrokeColor((d:object)=>d===cityArea?theme.mapBoundary:!showingMapDetail&&isSelected(d)?selectedStroke:null)
    .polygonsTransitionDuration(0);
  paintCountries();
  const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
  const touchFirst=window.parent!==window&&window.matchMedia('(pointer: coarse)').matches;
  const cityDetailScale=touchFirst?1.65:1;
  const controls=globe.controls();
  controls.enablePan=false;controls.minDistance=120;controls.maxDistance=800;controls.dampingFactor=.08;controls.autoRotateSpeed=.9;
  let contextLost=false,texturesReady=false;
  let recoveryTimer:number|undefined;
  let hoverPointer=false;
  const syncHover=()=>{
    const enabled=hoverPointer&&active&&!document.hidden&&!contextLost;
    if(globe.enablePointerInteraction()!==enabled)globe.enablePointerInteraction(enabled);
  };
  // City and country taps are resolved on pointerup below. Only hover needs raycasts between taps.
  host.addEventListener('pointerenter',event=>{hoverPointer=event.pointerType!=='touch';syncHover();});
  host.addEventListener('pointerleave',()=>{hoverPointer=false;syncHover();});
  const syncAnimation=()=>{
    const locked=focusedCountryId!==undefined||focusedLocalPlace;
    controls.enableDamping=!locked;
    controls.autoRotate=!locked&&!pendingFocus&&!reducedMotion.matches&&
      (!cityDetailEnabled||(gestureAltitude===undefined&&globe.pointOfView().altitude>.5));
    syncHover();
    if(active&&!document.hidden&&!contextLost)globe.resumeAnimation();
    else globe.pauseAnimation();
  };
  syncAnimation();
  reducedMotion.addEventListener('change',syncAnimation);
  globe.lights(appearance.lights);
  appearance.attachTo(globe.scene(),globe.camera() as PerspectiveCamera);
  const highlight=(place?:Place,geoId?:string)=>{
    const country=place?.kind==='country'?place:places.find(p=>p.kind==='country'&&(p.id===place?.parentId||p.name.en===place?.country));
    const polygon=countries.features.find(p=>geoId?String(p.id)===geoId:country&&(clean(String(p.properties?.name||''))===clean(country.name.en)||(country.aliases||[]).some(a=>clean(a)===clean(String(p.properties?.name||'')))));
    selectedCountryId=polygon&&polygon.id!=null?String(polygon.id):undefined;
    paintCountries();
    return polygon;
  };
  const configureRenderer=()=>{
    globe.renderer().toneMapping=NoToneMapping;
    globe.renderer().toneMappingExposure=1.0;
    globe.renderer().outputColorSpace=SRGBColorSpace;
  };
  configureRenderer();
  // A resize or restored WebGL context clears the drawing buffer even when the
  // animation loop is paused. Paint again after globe.gl's deferred size update.
  let repaintRequest:number|undefined;
  const repaint=()=>{
    if(repaintRequest!==undefined)cancelAnimationFrame(repaintRequest);
    repaintRequest=requestAnimationFrame(()=>{repaintRequest=requestAnimationFrame(()=>{
      repaintRequest=undefined;
      if(!contextLost&&host.clientWidth>0&&host.clientHeight>0)globe.renderer().render(globe.scene(),globe.camera());
    });});
  };
  const setCameraPose=(pov:{lat:number;lng:number;altitude:number})=>{
    const camera=globe.camera();
    globe.pointOfView(pov,0);
    // OrbitControls points the camera at its target on its next animation tick.
    // Bridge commands and hit testing can read the pose before that tick.
    camera.lookAt(controls.target);
    camera.updateMatrixWorld();
  };
  // The initial view frames the whole planet with breathing room for the starfield,
  // matching the reference presentation instead of an edge-to-edge zoom.
  let lastWidth=0,lastHeight=0;
  let closeRender=false;
  const syncRenderResolution=(altitude:number)=>{
    if(!lastWidth||!lastHeight||contextLost)return;
    // Keep the drawing buffer stable during pinches and animated camera moves.
    if(gestureAltitude===undefined&&!pendingFocus){
      closeRender=cityDetailEnabled&&altitude<(closeRender?.11:.08);
    }
    const pixelBudget=touchFirst?(closeRender?1_350_000:720_000):(closeRender?2_600_000:1_300_000);
    const ratio=Math.min(window.devicePixelRatio||1,closeRender?2.5:2,
      Math.max(1,Math.sqrt(pixelBudget/(lastWidth*lastHeight))));
    const renderer=globe.renderer();
    if(renderer.getPixelRatio()!==ratio){renderer.setPixelRatio(ratio);repaint();}
  };
  const framedAltitude=(width:number,height:number,diameterRatio:number)=>{
    const fov=(globe.camera() as PerspectiveCamera).fov||50;
    const angle=Math.atan((Math.min(width,height)*diameterRatio/height)*Math.tan(fov*Math.PI/360));
    return Math.min(1/Math.sin(angle),controls.maxDistance/globe.getGlobeRadius())-1;
  };
  const overviewAltitude=(width:number,height:number)=>framedAltitude(width,height,.75);
  const updateMapDetail=(altitude:number)=>{
    if(!lastWidth||!lastHeight)return;
    const plateOpacity=cityDetailEnabled?Math.min(1,Math.max(0,(altitude-.19)/.25)):1;
    const updatePlateOpacity=()=>{
      plateCap.selected.opacity=(showingMapDetail?.27:.45)*plateOpacity;
      plateCap.base.opacity=.12*plateOpacity;
      plateSide.selected.opacity=.25*plateOpacity;
      plateSide.base.opacity=.1*plateOpacity;
      for(const material of [plateCap.base,plateCap.selected,plateSide.base,plateSide.selected])material.visible=plateOpacity>0;
    };
    const overview=overviewAltitude(lastWidth,lastHeight);
    // Apparent diameter changes with both zoom and viewport size. Use a small
    // gap between the two thresholds so a slow pinch doesn't flicker.
    const magnification=Math.sqrt(overview*(2+overview)/(altitude*(2+altitude)));
    const near=magnification>=(showingMapDetail?1.17:1.27);
    if(near&&!mapDetail&&buildMapDetail&&gestureAltitude===undefined&&!pendingFocus){
      mapDetail=buildMapDetail(outlineRadius);
      globe.scene().add(mapDetail.outlines);
    }
    if(near&&!mapDetail&&!loadingMapDetail){
      loadingMapDetail=true;
      void import('./map-detail').then(({createMapDetail})=>{
        buildMapDetail=createMapDetail;
        updateMapDetail(globe.pointOfView().altitude);
      }).catch(()=>{ /* Keep the coarse map if the optional detail layer fails to load. */ });
    }
    const show=near&&!!mapDetail;
    if(show===showingMapDetail){updatePlateOpacity();return;}
    showingMapDetail=show;
    overviewOutlines.visible=!show;
    if(mapDetail)mapDetail.outlines.visible=show;
    updatePlateOpacity();
    paintCountries();
    repaint();
  };
  let mapTilesVisible=false;
  const updateTerrainBlend=(altitude:number)=>{
    const zoom=Math.max(0,Math.min(1,(.34-altitude/cityDetailScale)/.13));
    appearance.setMapBlend(cityDetailEnabled&&mapTilesVisible?.9*zoom*zoom*(3-2*zoom):0);
  };
  let labelsNeedLayout=false;
  const updateCityDetail=(pose=globe.pointOfView())=>{
    syncRenderResolution(pose.altitude);
    if(cityDetail){
      const moving=gestureAltitude!==undefined||!!pendingFocus;
      cityDetail.update(pose,active&&cityDetailEnabled&&!contextLost,moving);
      let band=0;
      for(const [index,kind] of labelKinds.entries()){
        const opacity=Math.round(cityDetail.labelOpacity(kind,pose.altitude)*32)/32;
        if(opacity>0)band|=1<<index;
        if(labelOpacityValues[index]!==opacity){
          labelOpacityValues[index]=opacity;
          host.style.setProperty(`--map-label-${kind}`,String(opacity));
        }
      }
      if(band!==labelBand){labelBand=band;labelsNeedLayout=true;}
      if(labelsNeedLayout&&(!moving||!cityLabels.length))updateCityMarkers();
      return;
    }
    if(!cityDetailEnabled||!active||pose.altitude>=.45*cityDetailScale||loadingCityDetail)return;
    loadingCityDetail=true;
    void import('./city-detail').then(({createCityDetail})=>{
      cityDetail=createCityDetail(globe.getGlobeRadius()*(1+mapSurfaceAltitude),cityDetailScale,(labels,loaded)=>{
        cityLabels=labels;
        mapTilesVisible=loaded;
        updateTerrainBlend(globe.pointOfView().altitude);
        detailCredits.hidden=!loaded;
        updateCityMarkers();
        repaint();
      });
      globe.scene().add(cityDetail.group);
      cityDetail.prepare();
      updateCityDetail();
    }).catch(()=>{loadingCityDetail=false;});
  };
  let overviewLabelOpacity=-1;
  const updateOverviewOpacity=(altitude:number)=>{
    const blend=Math.max(0,Math.min(1,(altitude/cityDetailScale-.34)/.25));
    const opacity=Math.round(blend*blend*(3-2*blend)*32)/32;
    if(opacity===overviewLabelOpacity)return;
    overviewLabelOpacity=opacity;
    host.style.setProperty('--overview-label-opacity',String(opacity));
  };
  const syncGestureSpeed=(altitude:number)=>{
    const distance=Math.max(0,altitude);
    const precision=.55+.45*distance/(distance+.18);
    // OrbitControls zooms the distance to the center, so compensate for the
    // much smaller distance to the visible surface in close views.
    const surfaceFactor=distance/(1+distance);
    const pinch=touchPointers.size>=2;
    const zoomLimit=pinch?(touchFirst?.43:.31):(touchFirst?.68:.36);
    controls.zoomSpeed=zoomLimit*surfaceFactor*precision;
    controls.rotateSpeed=distance*.17*precision;
  };
  let cameraUpdateFrame:number|undefined;
  globe.onZoom(({altitude})=>{
    // OrbitControls updates this value itself, so set it before the next input event.
    syncGestureSpeed(altitude);
    if(cameraUpdateFrame!==undefined)return;
    cameraUpdateFrame=requestAnimationFrame(()=>{
      cameraUpdateFrame=undefined;
      if(contextLost)return;
      const pose=globe.pointOfView();
      updateMapDetail(pose.altitude);
      updateTerrainBlend(pose.altitude);
      updateOverviewOpacity(pose.altitude);
      if(cityDetailEnabled){
        if(pose.altitude<=.5)controls.autoRotate=false;
        updateCityDetail(pose);
      }
    });
  });
  const countryAltitude=(polygon?:Feature<Geometry>)=>{
    // Use the equivalent angular radius so split territories and the date line
    // don't make a country appear wider than it is.
    const radius=polygon?Math.sqrt(geoArea(polygon)/Math.PI):.18;
    const diameterRatio=String(polygon?.id)==='156'?1:.90+.65*Math.max(0,1-radius/.26);
    return framedAltitude(lastWidth,lastHeight,diameterRatio*1.14);
  };
  const resize=()=>{
    const width=host.clientWidth,height=host.clientHeight;
    if(width<=0||height<=0)return;
    if(width!==lastWidth||height!==lastHeight){
      lastWidth=width;lastHeight=height;
      globe.width(width).height(height);paintStars();
      if(untouched)setCameraPose({lat:22,lng:85,altitude:overviewAltitude(width,height)});
      updateMapDetail(globe.pointOfView().altitude);
    }
    syncRenderResolution(globe.pointOfView().altitude);
    updateOverviewOpacity(globe.pointOfView().altitude);
    repaint();
  };
  window.addEventListener('resize',()=>{resize();syncAnimation();});resize();
  new ResizeObserver(()=>{resize();syncAnimation();}).observe(host);
  const finishFocus=()=>{
    if(!pendingFocus)return;
    clearTimeout(focusTimer);setCameraPose(pendingFocus);pendingFocus=undefined;
    syncAnimation();
    updateMapDetail(globe.pointOfView().altitude);
    updateCityDetail();
    if(cityLabels.length)updateCityMarkers();
    if(!contextLost)globe.renderer().render(globe.scene(),globe.camera());
    emit('cameraChanged',{...globe.pointOfView()});
  };
  const cancelFocus=()=>{
    if(!pendingFocus)return;
    clearTimeout(focusTimer);
    pendingFocus=undefined;
    setCameraPose(globe.pointOfView());
    syncAnimation();
  };
  const focusCamera=(pov:{lat:number;lng:number;altitude:number},duration=850)=>{
    clearTimeout(focusTimer);pendingFocus=pov;
    syncAnimation();
    if(!active||reducedMotion.matches){finishFocus();return;}
    globe.pointOfView(pov,duration);
    focusTimer=window.setTimeout(finishFocus,duration+30);
  };
  const setLocatedPlace=(place?:Place)=>{
    if(!place&&!locatedPlace)return;
    locatedPlace=place;
    // The renderer attaches mesh references to its point records. Keep those off bridge payloads.
    globe.pointsData(place?.kind==='country'?[{...place}]:[]);
  };
  const updateCityMarkers=()=>{
    labelsNeedLayout=false;
    const polygon=countries.features.find(feature=>countryKey(feature)===focusedCountryId);
    const name=clean(String(polygon?.properties?.name||''));
    const countryId=focusedCatalogCountryId||(name?places.find(p=>p.kind==='country'&&
      [p.name.en,...(p.aliases||[])].some(alias=>clean(alias)===name))?.id:undefined);
    // Copy records so the renderer's object references never enter bridge payloads.
    const catalogCitiesVisible=!cityDetailEnabled||labelOpacityValues[labelKinds.indexOf('city')]>0;
    const markers=countryId&&catalogCitiesVisible?places.filter(p=>p.kind==='city'&&p.parentId===countryId):[];
    if(locatedPlace&&locatedPlace.kind!=='country')markers.unshift(locatedPlace);
    const altitude=markerAltitude();
    const occupied=markers.map(place=>globe.getScreenCoords(place.lat,place.lng,altitude));
    const names=new Set(markers.map(place=>place.name[cityLabelLocale]));
    const remaining={country:4,capital:5,city:12,regional:14,water:5,peak:2,district:20,route:5,park:4};
    // Catalog names are available immediately while the phone waits for its first vector tiles.
    const nearby:CityLabel[]=touchFirst&&labelBand>0&&!cityLabels.length
      ?places.filter(place=>place.kind==='city').map(place=>({
        lat:place.lat,lng:place.lng,zh:place.name.zh,en:place.name.en,kind:'city',rank:0,
      }))
      :cityLabels;
    const countryLabels:CityLabel[]=labelOpacityValues[0]>0?places.filter(place=>place.kind==='country').map(place=>({
      lat:place.lat,lng:place.lng,zh:place.name.zh,en:place.name.en,kind:'country',rank:0,
    })):[];
    const labels=[...countryLabels,...nearby].sort((a,b)=>labelKinds.indexOf(a.kind)-labelKinds.indexOf(b.kind)||a.rank-b.rank);
    const visibleLabels=labels.filter(label=>{
      if(!remaining[label.kind])return false;
      if(labelOpacityValues[labelKinds.indexOf(label.kind)]<=0)return false;
      const name=label[cityLabelLocale];
      if(names.has(name))return false;
      const screen=globe.getScreenCoords(label.lat,label.lng,altitude);
      if(screen.x<8||screen.y<12||screen.x>lastWidth-8||screen.y>lastHeight-12)return false;
      if(occupied.some(other=>Math.abs(other.x-screen.x)<54&&Math.abs(other.y-screen.y)<22))return false;
      occupied.push(screen);
      names.add(name);
      remaining[label.kind]--;
      return true;
    });
    const localizedLabels=[...markers,...overviewLabels,...visibleLabels].map(label=>{
      const existing=renderedLabels.get(label);
      if(existing)return existing;
      const record={...label};
      renderedLabels.set(label,record);
      return record;
    });
    globe.htmlElementsData(localizedLabels);
  };
  const clearCountryFocus=()=>{
    if(focusedCountryId===undefined&&!focusedLocalPlace)return;
    cancelFocus();
    focusedCountryId=undefined;
    focusedCatalogCountryId=undefined;
    focusedLocalPlace=false;
    cityArea=undefined;
    setLocatedPlace();
    updateCityMarkers();
    highlight();
    syncAnimation();
    emit('cameraChanged',{...globe.pointOfView(),cityAreaActive:false});
  };
  const countryKey=(polygon:Feature<Geometry>)=>String(polygon.id??polygon.properties?.name??'');
  const chooseCountry=(polygon:Feature<Geometry>)=>{
    const name=String(polygon.properties?.name||'');
    const known=places.find(p=>p.kind==='country'&&(clean(p.name.en)===clean(name)||(p.aliases||[]).some(a=>clean(a)===clean(name))));
    const [lng,lat]=geoCentroid(polygon);
    const countryId=countryKey(polygon);
    const alreadyFocused=focusedCountryId===countryId;
    const locatedCountry=alreadyFocused&&locatedPlace?.kind==='country'?locatedPlace:undefined;
    setLocatedPlace();
    if(cityArea)emit('cameraChanged',{...globe.pointOfView(),cityAreaActive:false});
    cityArea=undefined;
    focusedCountryId=countryId;
    focusedCatalogCountryId=known?.id;
    focusedLocalPlace=false;
    highlight(known,String(polygon.id??''));
    const target={lat:known?.lat??lat,lng:known?.lng??lng,altitude:countryAltitude(polygon)};
    // A land tap first brings that country into view. Only another tap on the
    // same country opens details; changing countries starts with a fresh focus.
    if(!alreadyFocused){updateCityMarkers();focusCamera(target);return;}
    // Settle on the target before opening the sheet, including rapid repeat taps.
    focusCamera(target);finishFocus();
    if(locatedCountry||known)emit('placeSelected',{place:locatedCountry||known});
    else emit('placeSelected',{geoId:String(polygon.id??''),geoName:name,lat,lng});
  };
  // A rotating camera can outpace the library's cached hover hit. Resolve each
  // stationary tap from the visible camera in the pointer event itself.
  let tap:{id:number;x:number;y:number}|null=null;
  const pointers=new Set<number>();
  host.addEventListener('pointerdown',event=>{
    if(!active||(event.target as Element).closest('.city-marker'))return;
    pointers.add(event.pointerId);
    if(event.pointerType==='touch'){
      touchPointers.add(event.pointerId);
      if(touchPointers.size===2)syncGestureSpeed(globe.pointOfView().altitude);
    }
    tap=pointers.size===1?{id:event.pointerId,x:event.clientX,y:event.clientY}:null;
    if(pointers.size>1)cancelFocus();
  },{capture:true});
  host.addEventListener('pointermove',event=>{
    if(!hoverPointer&&event.pointerType!=='touch'){hoverPointer=true;syncHover();}
    if(tap&&Math.hypot(event.clientX-tap.x,event.clientY-tap.y)>7){tap=null;cancelFocus();}
  },{capture:true});
  const releasePointer=(id:number)=>{
    pointers.delete(id);
    if(touchPointers.delete(id)&&touchPointers.size===1)syncGestureSpeed(globe.pointOfView().altitude);
  };
  host.addEventListener('pointercancel',event=>{releasePointer(event.pointerId);tap=null;},{capture:true});
  host.addEventListener('pointerup',event=>{
    releasePointer(event.pointerId);const pressed=tap;tap=null;
    if(!active||!pressed||pressed.id!==event.pointerId||Math.hypot(event.clientX-pressed.x,event.clientY-pressed.y)>7)return;
    const rect=host.getBoundingClientRect();
    const x=event.clientX-rect.left,y=event.clientY-rect.top;
    const coords=globe.toGlobeCoords(x,y);
    if(!coords){clearCountryFocus();return;}
    // Only a location already selected in search has an actionable marker.
    if(locatedPlace?.kind==='country'){
      const marker=globe.getScreenCoords(locatedPlace.lat,locatedPlace.lng,countryMarkerAltitude);
      if(Math.hypot(marker.x-x,marker.y-y)<16){
        finishFocus();
        emit('placeSelected',{place:locatedPlace});
        return;
      }
    }
    const features=showingMapDetail&&mapDetail?mapDetail.countries.features:countries.features;
    const polygon=features.find(feature=>geoContains(feature,[coords.lng,coords.lat]));
    if(polygon){untouched=false;chooseCountry(polygon);}
    else clearCountryFocus();
  },{capture:true});
  host.addEventListener('wheel',()=>{if(active){cancelFocus();syncGestureSpeed(globe.pointOfView().altitude);}},{capture:true,passive:true});
  controls.addEventListener('start',()=>{
    untouched=false;
    clearTimeout(cameraTimer);
    const altitude=globe.pointOfView().altitude;
    gestureAltitude??=altitude;
    syncGestureSpeed(altitude);
    syncAnimation();
  });
  controls.addEventListener('end',()=>{
    syncAnimation();
    clearTimeout(cameraTimer);
    cameraTimer=window.setTimeout(()=>{
      gestureAltitude=undefined;
      updateMapDetail(globe.pointOfView().altitude);
      if(cityDetailEnabled){syncAnimation();updateCityDetail();}
      if(pendingFocus)return;
      if(cityLabels.length)updateCityMarkers();
      const pose=globe.pointOfView();
      emit('cameraChanged',{...pose});
    },cityDetailEnabled?160:400);
  });
  const receive=(command:GlobeCommand)=>{
    if(!command||command.bridgeVersion!==1||!command.data)return;
    const d=command.data;
    if(command.event==='setMarkers'){
      if(Array.isArray(d.places))places=(d.places as Place[]).filter(p=>p&&typeof p.id==='string'&&Number.isFinite(p.lat)&&Number.isFinite(p.lng));
      if((d.locale==='zh'||d.locale==='en')&&d.locale!==cityLabelLocale){
        cityLabelLocale=d.locale;
        document.documentElement.lang=d.locale;
        // Globe.gl creates each text element only once per data record.
        renderedLabels=new WeakMap();
        repaint();
      }
      cityDetailEnabled=d.cityDetail===true;
      controls.minDistance=globe.getGlobeRadius()*(cityDetailEnabled?1.019:1.2);
      updateCityMarkers();
      syncAnimation();
    }
    if(command.event==='focusPlace'){
      const p=d.place as Place|undefined;
      if(p&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)){
        untouched=false;
        const area=d.area as typeof cityArea;
        cityArea=p.kind!=='country'&&(area?.geometry?.type==='Polygon'||area?.geometry?.type==='MultiPolygon')?normalizeCityArea(area):undefined;
        const polygon=highlight(cityArea?undefined:p);
        focusedCountryId=p.kind==='country'?(polygon?countryKey(polygon):p.id):undefined;
        focusedCatalogCountryId=p.kind==='country'?p.id:undefined;
        focusedLocalPlace=p.kind!=='country';
        setLocatedPlace(d.locateOnly===true?p:undefined);
        updateCityMarkers();
        const bounds=d.bounds as [[number,number],[number,number]]|undefined;
        if(cityArea&&bounds){
          const [[west,south],[east,north]]=bounds;
          const lat=(south+north)/2,lng=(west+east)/2;
          const fov=(globe.camera() as PerspectiveCamera).fov;
          const span=Math.max(north-south,(east-west)*Math.cos(lat*Math.PI/180)*lastHeight/Math.max(lastWidth,1));
          const altitude=Math.max(.024,span*Math.PI/180/(1.35*Math.tan(fov*Math.PI/360)));
          focusCamera({lat,lng,altitude});
        }else focusCamera({lat:p.lat,lng:p.lng,altitude:p.kind==='country'?countryAltitude(polygon):d.locateOnly===true?.056:.65});
      }
    }
    if(command.event==='clearCountryFocus')clearCountryFocus();
    if(command.event==='restoreCamera'&&Number.isFinite(d.lat)&&Number.isFinite(d.lng)&&Number.isFinite(d.altitude)){
     untouched=false;
     const pose={lat:Number(d.lat),lng:Number(d.lng),altitude:Number(d.altitude)};
     if(d.animated===true&&active&&!reducedMotion.matches){focusCamera(pose,450);return;}
     clearTimeout(focusTimer);pendingFocus=undefined;
     if(cityDetailEnabled){
      // Clear rotation still queued by OrbitControls before moving to a known map center.
      controls.autoRotate=false;
      controls.enableDamping=false;
      controls.update();
     }
     setCameraPose(pose);syncAnimation();
     updateCityDetail();
     // A restored view must land immediately, even while the animation loop is
     // paused, so hit-testing and the visible frame both use the settled camera.
     if(!contextLost)globe.renderer().render(globe.scene(),globe.camera());}
    if(command.event==='setActive'){active=d.active!==false;controls.enabled=active&&!contextLost;document.documentElement.classList.toggle('globe-idle',!active);setTwinkleVisible(active);if(active)resize();else{finishFocus();tap=null;pointers.clear();touchPointers.clear();}syncAnimation();updateCityDetail();}
    if(command.event==='setTheme')document.documentElement.dataset.theme=String(d.theme||'ocean');
  };
  updateCityMarkers();
  window.OurworldGlobe={receive,get ready(){return texturesReady&&!contextLost;}};
  window.addEventListener('message',e=>{if(e.source===window.parent&&(e.origin===window.location.origin||e.origin==='null'))receive(e.data);});
  const resumeView=()=>{if(document.hidden)return;resize();syncAnimation();};
  document.addEventListener('visibilitychange',()=>{document.hidden?syncAnimation():resumeView();});
  window.addEventListener('pageshow',resumeView);
  window.addEventListener('focus',resumeView);
  const announceReady=(recovered=false)=>{
    document.getElementById('boot')?.classList.add('done');
    requestAnimationFrame(()=>requestAnimationFrame(()=>{if(!contextLost)emit('rendererReady',{version:1,style:'blue-marble',borders:true,texturesReady:true,textureCount:2,loadedTextureCount:2,lighting:'uniform-view-relative',clouds:'baked',dayNight:false,recovered});}));
  };
  const canvas=globe.renderer().domElement;
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault();contextLost=true;controls.enabled=false;
    finishFocus();tap=null;pointers.clear();touchPointers.clear();
    syncAnimation();
    document.getElementById('boot')?.classList.remove('done');
    clearTimeout(recoveryTimer);recoveryTimer=window.setTimeout(()=>{
      if(contextLost)emit('rendererError',{message:'WebGL context recovery timed out',recoverable:true});
    },5000);
  });
  canvas.addEventListener('webglcontextrestored',()=>{
    contextLost=false;clearTimeout(recoveryTimer);configureRenderer();
    appearance.configure(globe.globeMaterial() as import('three').MeshPhongMaterial,globe.renderer().capabilities.getMaxAnisotropy());
    controls.enabled=active;resize();syncAnimation();
    if(texturesReady)announceReady(true);
  });
  globe.onGlobeReady(()=>{
    // globe.gl has applied the day + bump textures to its Phong material; tune colour
    // space, anisotropy and relief strength once so the photographs stay accurate.
    appearance.configure(globe.globeMaterial() as import('three').MeshPhongMaterial,globe.renderer().capabilities.getMaxAnisotropy());
    texturesReady=true;resize();
    syncAnimation();
    announceReady();
  });
}
void mount().catch(error=>{
  document.getElementById('boot')?.classList.add('done');
  document.getElementById('fallback')!.style.display='block';emit('rendererError',{message:error instanceof Error?error.message:'WebGL unavailable'});
});
