import Globe from 'globe.gl';
import { geoCentroid, geoContains } from 'd3-geo';
import { Color, DoubleSide, MathUtils, MeshBasicMaterial, NoToneMapping, SRGBColorSpace, TextureLoader, type MeshPhongMaterial, type PerspectiveCamera, type Texture } from 'three';
import { createEarthAppearance } from './earth-material';
import { theme } from './theme';
import { atlas,countries } from './atlas';
import { createAreaFill,createCityOutline,createMapOutlines } from './map-outlines';
import { countryLabelsZh } from './country-labels-zh';
import { countryCenter, countryLabelPosition } from './country-center';
import { placeCountryLabel,placeLandLabel } from './label-placement';
import cityCoasts from './city-coasts.json';
import { countryFrame } from './country-framing';
import type { Feature, Geometry,MultiPolygon,Polygon } from 'geojson';
import type {CityLabel} from './city-detail';
import { cityContains, isTranslationLocale, placeText, resolveInterfaceLocale, type Place, type CityMapLabel, type GlobeCommand, type GlobeEvent } from '@yotrip/contracts';

declare global { interface Window { YoTripGlobe:{receive:(command:GlobeCommand)=>void;readonly ready:boolean}; OurworldGlobe?:Window['YoTripGlobe']; AndroidBridge?:{postMessage:(value:string)=>void}; AndroidGlobe?:{postMessage:(value:string)=>void}; webkit?:{messageHandlers?:{yotripGlobe?:{postMessage:(value:unknown)=>void};globe?:{postMessage:(value:unknown)=>void}}} } }

const host=document.getElementById('globe')!;
let places:Place[]=[];
let active=true;
let covered=false;
let untouched=true;
let cameraTimer:number|undefined;
// Labels on the base globe sit above the highlighted country plate.
const countryMarkerAltitude=.02;
const emit=(event:GlobeEvent['event'],data:Record<string,unknown>)=>{
  const message:GlobeEvent={bridgeVersion:1,event,data};
  if(window.parent!==window) window.parent.postMessage(message,window.location.origin==='null'?'*':window.location.origin);
  window.AndroidBridge?.postMessage(JSON.stringify(message));
  window.AndroidGlobe?.postMessage(JSON.stringify(message));
  window.webkit?.messageHandlers?.yotripGlobe?.postMessage(message);
  window.webkit?.messageHandlers?.globe?.postMessage(message);
};
const clean=(s:string)=>s.toLowerCase().replace(/[^a-z]/g,'').replace('unitedstatesofamerica','unitedstates').replace('russianfederation','russia');
const cityNameKey=(name:string)=>name.normalize('NFKD').toLowerCase()
  .replace(/\p{M}/gu,'').replace(/(?:市|\s+city)$/u,'').replace(/[^\p{L}\p{N}]/gu,'');
const baseCap=new MeshBasicMaterial({color:theme.focusDeep,opacity:.12,transparent:true,depthWrite:false,side:DoubleSide,forceSinglePass:true});
const selectionMaterial=(opacity:number)=>new MeshBasicMaterial({
  color:theme.focus,opacity,transparent:true,depthWrite:false,side:DoubleSide,forceSinglePass:true,
});

// A repeated star pattern can follow the camera around the globe without repainting each frame.
const starfield=document.getElementById('starfield')!;
const starCanvas=document.getElementById('stars') as HTMLCanvasElement;
const twinkle=document.getElementById('twinkle')!;
const starTurnsPerOrbit=3;
const starOverscan=.24;
const starHeightScale=1+2*starOverscan;
const starPixelBudget=2_000_000;
let starTransform='';
const syncStars=(latitude:number,longitude:number)=>{
  const turns=MathUtils.euclideanModulo(longitude/(2*Math.PI)*starTurnsPerOrbit,1);
  const x=(-50*turns).toFixed(4);
  const y=((latitude/(Math.PI/2)-1)*starOverscan/starHeightScale*100).toFixed(4);
  const transform=`translate3d(${x}%,${y}%,0)`;
  if(starTransform!==transform){starfield.style.transform=transform;starTransform=transform;}
};
const paintStars=()=>{
  const width=window.innerWidth,height=window.innerHeight*starHeightScale;
  if(width<=0||height<=0)return;
  const dpr=Math.min(window.devicePixelRatio||1,2,Math.sqrt(starPixelBudget/(width*height*2)));
  const tileWidth=Math.max(1,Math.floor(width*dpr)),tileHeight=Math.max(1,Math.floor(height*dpr));
  starfield.style.width=`${width*2}px`;starfield.style.height=`${height}px`;
  starCanvas.width=tileWidth*2;starCanvas.height=tileHeight;
  const context=starCanvas.getContext('2d');if(!context)return;
  context.setTransform(tileWidth/width,0,0,tileHeight/height,0,0);
  context.save();context.beginPath();context.rect(0,0,width,height);context.clip();
  let seed=20261106;
  const next=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  const count=Math.max(90,Math.round(width*height/6500));
  context.fillStyle=theme.starSoft;
  for(let i=0;i<count;i++){const r=next()<.12?1.6:next()<.5?1.1:.7;context.globalAlpha=.22+next()*.55;context.beginPath();context.arc(next()*width,next()*height,r,0,7);context.fill();}
  const bright=Math.round(count*.08);
  context.fillStyle=theme.starBright;
  for(let i=0;i<bright;i++){const x=next()*width,y=next()*height;context.globalAlpha=.85;context.beginPath();context.arc(x,y,1.7,0,7);context.fill();context.globalAlpha=.25;context.fillRect(x-4,y-.4,8,.8);context.fillRect(x-.4,y-4,.8,8);}
  context.restore();
  context.resetTransform();
  context.drawImage(starCanvas,0,0,tileWidth,tileHeight,tileWidth,0,tileWidth,tileHeight);
  if(!twinkle.childElementCount){
    const tile=document.createElement('div');
    for(let i=0;i<26;i++){
      const star=document.createElement('i');
      star.style.left=`${next()*100}%`;star.style.top=`${next()*100}%`;star.style.animationDelay=`${next()*5}s`;
      tile.appendChild(star);
    }
    twinkle.append(tile,tile.cloneNode(true));
  }
};
// While the globe is inactive the twinkle layer is removed from composition
// entirely so a frozen frame stays byte-identical.
const setTwinkleVisible=(visible:boolean)=>{twinkle.style.display=visible?'':'none';};
paintStars();
syncStars(0,0);

async function mount(){
  document.documentElement.style.background=theme.space;
  document.getElementById('fallback')!.style.background=theme.space;
  const appearance=createEarthAppearance();
  let locatedPlace:Place|undefined;
  let cityMarker:(Place&{fontSize:number})|undefined;
  let cityPose:{lat:number;lng:number;altitude:number}|undefined;
  let locatedCityLabel:CityMapLabel|undefined;
  const seenCityLabels=new Map<string,CityMapLabel>();
  let unlockedCity:{place:Place;marker:Place}|undefined;
  let savedLocale:string|null=null;
  if(window.parent!==window){
    try{savedLocale=localStorage.getItem('ourworld.locale');}catch{/* The host sends its locale once ready. */}
  }
  let cityLabelLocale=resolveInterfaceLocale(savedLocale,navigator.languages?.[0] || navigator.language);
  const localizeGlobe=()=>{
    const [loading,unavailable]={
      zh:['正在加载地球','地球暂不可用'],'zh-TW':['正在載入地球','地球暫時無法使用'],
      en:['Loading globe','Globe unavailable'],es:['Cargando el globo','Globo no disponible'],
      fr:['Chargement du globe','Globe indisponible'],de:['Globus wird geladen','Globus nicht verfügbar'],
    }[cityLabelLocale];
    document.documentElement.lang=cityLabelLocale==='zh'?'zh-CN':cityLabelLocale;
    document.getElementById('boot')!.setAttribute('aria-label',loading);
    document.getElementById('fallback')!.setAttribute('aria-label',unavailable);
  };
  localizeGlobe();
  type LockedCountryLabel=Pick<CityLabel,'lat'|'lng'|'zh'|'en'>&{kind:'locked-country';fontSize?:number};
  type MapMarker=Place|CityLabel|LockedCountryLabel;
  let renderedLabels=new WeakMap<MapMarker,MapMarker>();
  const labelFades=new WeakMap<MapMarker,{floor:number;element?:HTMLElement}>();
  const catalogCityLabels=new WeakMap<Place,CityLabel>();
  const catalogCitiesByName=new Map<string,Place[]>();
  let cityMatches=new WeakMap<CityLabel,Place|undefined>();
  let cityDetailEnabled=false;
  let cityDetail:ReturnType<typeof import('./city-detail').createCityDetail>|undefined;
  let loadingCityDetail=false;
  let cityLabels:CityLabel[]=[];
  const labelKinds=['capital','city','regional','water','peak','district','route','park'] as const;
  const labelLimits={capital:5,city:12,regional:14,water:5,peak:2,district:20,route:5,park:4};
  const fadeFloors=labelKinds.map(kind=>Array.from({length:labelLimits[kind]},(_,index)=>
    .8*Math.sqrt(index/(labelLimits[kind]-1))));
  const labelCounts=labelKinds.map(()=>0);
  let labelDensityBand=-1;
  let lastLabelLayout=0;
  const labelOpacityValues=labelKinds.map(()=>-1);
  let cityArea:Feature<Polygon|MultiPolygon>|undefined;
  // Use the same shallow offset for the map geometry, text and hit projections.
  const mapSurfaceAltitude=.0012;
  const markerAltitude=()=>cityDetailEnabled?mapSurfaceAltitude:countryMarkerAltitude;
  const cityCap=selectionMaterial(.2),countryCap=selectionMaterial(.27);
  const detailCredits=document.getElementById('city-detail-credits')!;
  const boundaryCredit=document.getElementById('city-boundary-credit')!;
  const [boundarySourceLink,boundaryLicenseLink]=Array.from(boundaryCredit.querySelectorAll('a'));
  let gestureAltitude:number|undefined;
  const touchPointers=new Set<number>();
  let lockedLabelLayoutFrame:number|undefined;
  const obscuredLabels=new Set<HTMLElement>();
  const layoutLockedCountryLabel=()=>{
    if(lockedLabelLayoutFrame!==undefined||(!lockedCountryLabel&&!obscuredLabels.size))return;
    lockedLabelLayoutFrame=requestAnimationFrame(()=>{
      lockedLabelLayoutFrame=undefined;
      const locked=lockedCountryLabel&&host.querySelector<HTMLElement>('[data-kind="locked-country"]');
      const bounds=locked?.getBoundingClientRect();
      const next=new Set<HTMLElement>();
      if(bounds?.width&&bounds.height){
        // Read the projected text bounds before changing visibility so fonts and zoom are reflected.
        host.querySelectorAll<HTMLElement>('.city-marker').forEach(label=>{
          if(label===locked)return;
          const rect=label.getBoundingClientRect();
          const gap=3;
          if(rect.width&&rect.height&&rect.left<bounds.right+gap&&rect.right>bounds.left-gap&&
            rect.top<bounds.bottom+gap&&rect.bottom>bounds.top-gap)next.add(label);
        });
      }
      for(const label of obscuredLabels){
        if(next.has(label))continue;
        label.removeAttribute('data-overlaps-locked-country');
        obscuredLabels.delete(label);
      }
      for(const label of next){
        if(obscuredLabels.has(label))continue;
        label.setAttribute('data-overlaps-locked-country','');
        obscuredLabels.add(label);
      }
    });
  };
  const matchCatalogCity=(label:CityLabel)=>{
    if(!['capital','city','regional','district'].includes(label.kind))return;
    if(cityMatches.has(label))return cityMatches.get(label);
    let nearest:Place|undefined;
    let distance=.45;
    for(const name of [label.zh,label.en]){
      for(const city of catalogCitiesByName.get(cityNameKey(name))||[]){
        const lngDifference=((city.lng-label.lng+540)%360)-180;
        const offset=Math.hypot(city.lat-label.lat,lngDifference*Math.cos(label.lat*Math.PI/180));
        if(offset<distance){distance=offset;nearest=city;}
      }
    }
    cityMatches.set(label,nearest);
    return nearest;
  };
  const selectPlace=(placeId:string)=>{
    if(!active)return;
    if(cityDetailEnabled&&focusedLocalPlace&&locatedPlace?.id!==placeId){
      clearCountryFocus();
      return;
    }
    const place=locatedPlace?.id===placeId?locatedPlace:
      unlockedCity?.place.id===placeId?unlockedCity.place:places.find(place=>place.id===placeId);
    const cityLabel=placeId===locatedPlace?.id||placeId===unlockedCity?.place.id?
      locatedCityLabel:seenCityLabels.get(placeId);
    if(place)emit('placeSelected',{
      place,...(cityLabel?{cityLabel}:{}),
      locateOnly:cityDetailEnabled&&place.kind==='city'&&locatedPlace?.id!==place.id,
      focusedAreaPending:cityDetailEnabled&&place.kind==='city'&&locatedPlace?.id===place.id&&!cityArea,
    });
  };
  const bindPlaceButton=(button:HTMLButtonElement,placeId:string,mapCity:boolean)=>{
    button.type='button';
    // Let the canvas receive every pointer in a drag or pinch, including over labels.
    if(mapCity)button.dataset.mapCity=placeId;
    else button.addEventListener('pointerdown',event=>event.stopPropagation());
    button.addEventListener('click',()=>selectPlace(placeId));
  };
  const progressiveTextures=window.parent!==window;
  const fullDayUrl=new URL('textures/earth-day.jpg?v=4k',document.baseURI).href;
  const reliefUrl=new URL('textures/earth-topology.png',document.baseURI).href;
  const globe=new Globe(host,{animateIn:false,waitForGlobeReady:!progressiveTextures})
    .backgroundColor('rgba(0,0,0,0)')
    .enablePointerInteraction(false)
    .showAtmosphere(true)
    .atmosphereAltitude(.36)
    .atmosphereColor(new Color(theme.atmosphere).multiplyScalar(.55).getStyle())
    .globeCurvatureResolution(1.8)
    .htmlAltitude(markerAltitude).htmlTransitionDuration(0)
    .htmlElement((d:object)=>{
      const city=d as MapMarker;
      const anchor=document.createElement('div');
      anchor.className='city-marker-anchor';
      layoutLockedCountryLabel();
      if(!('id' in city)){
        const matched=cityDetailEnabled&&city.kind!=='locked-country'?matchCatalogCity(city):undefined;
        const label=document.createElement(matched?'button':'span');
        if(matched&&label instanceof HTMLButtonElement)bindPlaceButton(label,matched.id,true);
        label.className='city-marker city-map-label';
        label.dataset.kind=city.kind;
        if(city.kind==='locked-country'){
          label.style.setProperty('--map-label-opacity','1');
          if(city.fontSize)label.style.fontSize=city.fontSize+'px';
        }
        else{
          label.style.setProperty('--map-label-band',`var(--map-label-${city.kind},0)`);
          const fade=labelFades.get(city);
          if(fade){
            label.style.setProperty('--map-label-floor',String(fade.floor));
            fade.element=label;
          }
          label.classList.add('city-map-label-enter');
        }
        label.textContent=placeText(city,cityLabelLocale);
        anchor.append(label);
        return anchor;
      }
      const button=document.createElement('button');
      bindPlaceButton(button,city.id,cityDetailEnabled&&city.kind==='city');
      button.className='city-marker';
      const appearance=cityDetailEnabled&&city.kind==='city'?locatedCityLabel:undefined;
      if(appearance)button.dataset.kind=appearance.kind;
      if('fontSize' in city)button.style.fontSize=city.fontSize+'px';
      button.textContent=placeText(appearance?.name,cityLabelLocale)||placeText(city.name,cityLabelLocale)||city.name.en;
      anchor.append(button);
      return anchor;
    });
  if(!progressiveTextures)globe.globeImageUrl(fullDayUrl).bumpImageUrl(reliefUrl);
  const countryKey=(polygon:Feature<Geometry>)=>String(polygon.id??polygon.properties?.name??'');
  let selectedCountry:Feature<Geometry>|undefined;
  let countryFill:ReturnType<typeof createAreaFill>|undefined;
  let focusedCountryId:string|undefined;
  let focusedCatalogCountryId:string|undefined;
  type CameraPose={lat:number;lng:number;altitude:number;roll?:number};
  let countryView:{polygon?:Feature<Geometry>;pose:CameraPose}|undefined;
  let lockedCountryLabel:LockedCountryLabel|undefined;
  let focusedLocalPlace=false;
  let focusFrame:number|undefined;
  let queuedBoundary:typeof cityArea;
  let pendingFocus:CameraPose|undefined;
  let pendingCountryLookup:GlobeCommand|undefined;
  let mapDetail:ReturnType<typeof import('./map-detail').createMapDetail>|undefined;
  let buildMapDetail:typeof import('./map-detail')|undefined;
  let mapDetailRequest:Promise<void>|undefined;
  let showingMapDetail=false;
  const outlineRadius=globe.getGlobeRadius()*(1+mapSurfaceAltitude);
  let cityOutline:ReturnType<typeof createCityOutline>|undefined;
  let cityFill:ReturnType<typeof createAreaFill>|undefined;
  const setCityArea=(area?:typeof cityArea)=>{
    queuedBoundary=undefined;
    if(!area&&!cityArea)return;
    if(cityOutline){
      globe.scene().remove(cityOutline);
      cityOutline.geometry.dispose();
      cityOutline.material.dispose();
      cityOutline=undefined;
    }
    if(cityFill){
      globe.scene().remove(cityFill);
      cityFill.geometry.dispose();
      cityFill=undefined;
    }
    cityArea=area;
    cityMarker=undefined;
    boundaryCredit.hidden=true;
    const properties=area?.properties;
    if(typeof properties?.source==='string'&&typeof properties.license==='string'&&
      typeof properties.sourceUrl==='string'&&properties.sourceUrl.startsWith('https://')&&
      typeof properties.licenseUrl==='string'&&properties.licenseUrl.startsWith('https://')){
      boundarySourceLink.href=properties.sourceUrl;
      boundarySourceLink.textContent=properties.source;
      boundaryLicenseLink.href=properties.licenseUrl;
      boundaryLicenseLink.textContent=properties.license;
      boundaryCredit.hidden=false;
    }
    if(area){
      const polygons=area.geometry.type==='Polygon'?[area.geometry.coordinates]:area.geometry.coordinates;
      cityOutline=createCityOutline(polygons.flat(),outlineRadius);
      cityFill=createAreaFill(polygons,outlineRadius,cityCap);
      cityFill.renderOrder=4;
      globe.scene().add(cityFill,cityOutline);
      syncCityLabel();
      updateCityMarkers();
    }
  };
  // Keep the bundled overview mesh independent of the translucent country plates.
  const overviewOutlines=createMapOutlines(atlas,outlineRadius);
  globe.scene().add(overviewOutlines.group);
  // Country hit testing uses the atlas. Batch the static land in one draw
  // instead of rendering a cap and side wall for every individual island.
  const landPolygons=countries.features.flatMap(({geometry})=>
    geometry.type==='Polygon'?[geometry.coordinates]:geometry.type==='MultiPolygon'?geometry.coordinates:[]);
  const overviewLand=createAreaFill(landPolygons,outlineRadius,baseCap);
  globe.scene().add(overviewLand);
  const visibleCountry=(polygon:Feature<Geometry>)=>{
    const source=showingMapDetail&&mapDetail?mapDetail.countries:countries;
    return source.features.find(feature=>countryKey(feature)===countryKey(polygon))??polygon;
  };
  const paintSelection=()=>{
    if(countryFill){
      globe.scene().remove(countryFill);
      countryFill.geometry.dispose();
      countryFill=undefined;
    }
    if(!selectedCountry)return;
    const {geometry}=visibleCountry(selectedCountry);
    if(geometry.type!=='Polygon'&&geometry.type!=='MultiPolygon')return;
    const polygons=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates;
    countryFill=createAreaFill(polygons,outlineRadius,countryCap);
    globe.scene().add(countryFill);
  };
  const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
  const touchFirst=window.parent!==window&&window.matchMedia('(pointer: coarse)').matches;
  const cityDetailScale=touchFirst?1.65:1;
  const regionalDetailAltitude=.34*cityDetailScale;
  const controls=globe.controls();
  controls.enablePan=false;controls.minDistance=globe.getGlobeRadius()*1.035;controls.maxDistance=800;controls.dampingFactor=.16;controls.autoRotateSpeed=.9;
  let contextLost=false,texturesReady=false;
  let recoveryTimer:number|undefined;
  // Taps are resolved on pointerup. Leave globe.gl's continuous scene
  // raycasting off for both mouse and touch, including during inertia.
  const syncAnimation=()=>{
    const locked=focusedCountryId!==undefined||focusedLocalPlace;
    controls.enableDamping=!locked;
    controls.autoRotate=!covered&&!locked&&!pendingFocus&&!reducedMotion.matches&&
      (!cityDetailEnabled||(gestureAltitude===undefined&&globe.pointOfView().altitude>.5));
    if(active&&!covered&&!document.hidden&&!contextLost&&(!progressiveTextures||texturesReady))globe.resumeAnimation();
    else globe.pauseAnimation();
  };
  syncAnimation();
  reducedMotion.addEventListener('change',syncAnimation);
  globe.lights(appearance.lights);
  appearance.attachTo(globe.scene(),globe.camera() as PerspectiveCamera);
  const highlight=(place?:Place,geoId?:string)=>{
    const country=place?.kind==='country'?place:places.find(p=>p.kind==='country'&&(p.id===place?.parentId||p.name.en===place?.country));
    const matches=(p:Feature<Geometry>)=>geoId?String(p.id)===geoId:country&&
      (clean(String(p.properties?.name||''))===clean(country.name.en)||(country.aliases||[]).some(a=>clean(a)===clean(String(p.properties?.name||''))));
    const polygon=countries.features.find(matches)??buildMapDetail?.detailCountries.features.find(matches);
    if(polygon!==selectedCountry){
      selectedCountry=polygon;
      paintSelection();
    }
    return polygon;
  };
  const configureRenderer=()=>{
    globe.renderer().toneMapping=NoToneMapping;
    globe.renderer().toneMappingExposure=1.0;
    globe.renderer().outputColorSpace=SRGBColorSpace;
  };
  configureRenderer();
  const canvas=globe.renderer().domElement;
  const paintFrame=()=>{
    if(!contextLost&&(!progressiveTextures||texturesReady)&&host.clientWidth>0&&host.clientHeight>0)
      globe.renderer().render(globe.scene(),globe.camera());
  };
  // globe.gl applies size changes asynchronously. Even a one-pixel change when
  // the keyboard closes clears WebGL. Paint after both dimensions and camera
  // projection have updated, before the browser composites the cleared canvas.
  new MutationObserver(paintFrame).observe(canvas,{attributeFilter:['width','height']});

  // Coalesce deferred scene changes, including textures and context recovery.
  let repaintRequest:number|undefined;
  const repaint=()=>{
    if(repaintRequest!==undefined)cancelAnimationFrame(repaintRequest);
    repaintRequest=requestAnimationFrame(()=>{repaintRequest=requestAnimationFrame(()=>{
      repaintRequest=undefined;
      paintFrame();
    });});
  };
  // Rotate around the line of sight only. OrbitControls uses camera.up on
  // every tick, so a one-off rotation of the camera quaternion would snap back.
  const viewAxis=globe.camera().position.clone();
  let cameraRoll=0;
  let levelFrame:number|undefined;
  const orientCamera=(roll:number)=>{
    const camera=globe.camera();
    cameraRoll=roll;
    camera.up.set(0,1,0);
    if(roll)camera.up.applyAxisAngle(viewAxis.copy(camera.position).normalize(),roll);
    camera.lookAt(controls.target);
    camera.updateMatrixWorld();
  };
  const stopLeveling=()=>{
    if(levelFrame!==undefined)cancelAnimationFrame(levelFrame);
    levelFrame=undefined;
  };
  const returnToNorth=()=>{
    stopLeveling();
    if(!cameraRoll)return;
    if(reducedMotion.matches||!active||covered){orientCamera(0);return;}
    const initial=cameraRoll,started=performance.now();
    const step=(now:number)=>{
      const t=MathUtils.smootherstep(now-started,0,480);
      orientCamera(initial*(1-t));
      levelFrame=t<1?requestAnimationFrame(step):undefined;
    };
    levelFrame=requestAnimationFrame(step);
  };
  const setCameraPose=(pov:CameraPose)=>{
    stopLeveling();
    controls.target.set(0,0,0);
    globe.pointOfView(pov,0);
    orientCamera(pov.roll??0);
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
  let borderOpacity=0;
  let targetBorderOpacity=0;
  let lastBorderFrame=performance.now();
  // Ease opacity on the existing draw loop so it keeps settling after zoom stops.
  globe.scene().onBeforeRender=(_renderer,_scene,camera)=>{
    const {x,y,z}=camera.position;
    syncStars(Math.atan2(y,Math.hypot(x,z)),Math.atan2(x,z));
    if(showingMapDetail)mapDetail?.outlines.updateVisibility(camera.position);
    const now=performance.now();
    const seconds=(now-lastBorderFrame)/1000;
    lastBorderFrame=now;
    if(borderOpacity===targetBorderOpacity)return;
    const rate=targetBorderOpacity>borderOpacity?7:14;
    const next=MathUtils.damp(borderOpacity,targetBorderOpacity,rate,seconds);
    borderOpacity=reducedMotion.matches||!active||Math.abs(next-targetBorderOpacity)<.003?targetBorderOpacity:next;
    overviewOutlines.setBorderOpacity(borderOpacity);
    mapDetail?.outlines.setBorderOpacity(borderOpacity);
  };
  const loadMapDetail=()=>mapDetailRequest??=import('./map-detail').then(detail=>{
    buildMapDetail=detail;
    updateMapDetail(globe.pointOfView().altitude);
  }).catch(()=>{ /* Keep the coarse map if the optional detail layer fails to load. */ });
  const updateMapDetail=(altitude:number)=>{
    if(!lastWidth||!lastHeight)return;
    const updatePlateOpacity=()=>{
      overviewLand.visible=!showingMapDetail;
      const fadeFrom=Math.min(.44,countryView?.pose.altitude??.44);
      const opacity=cityDetailEnabled?MathUtils.smootherstep(altitude,fadeFrom*.45,fadeFrom):1;
      countryCap.opacity=(showingMapDetail?.27:.45)*opacity;
      countryCap.visible=opacity>0;
    };
    const overview=overviewAltitude(lastWidth,lastHeight);
    // Apparent diameter changes with both zoom and viewport size. Use a small
    // gap between the two thresholds so a slow pinch doesn't flicker.
    const magnification=Math.sqrt(overview*(2+overview)/(altitude*(2+altitude)));
    const nextBorderOpacity=MathUtils.smootherstep(magnification,1.15,1.70);
    if(nextBorderOpacity!==targetBorderOpacity&&borderOpacity===targetBorderOpacity){
      // A newly started fade must not count time before the zoom changed.
      lastBorderFrame=performance.now();
    }
    targetBorderOpacity=nextBorderOpacity;
    const near=magnification>=(showingMapDetail?1.17:1.27);
    // Keep the existing meshes throughout a flight. Loading and constructing the
    // atlas or rebuilding polygon strokes mid-rotation can block several frames.
    if(pendingFocus){updatePlateOpacity();return;}
    if(near&&!mapDetail&&buildMapDetail&&gestureAltitude===undefined){
      mapDetail=buildMapDetail.createMapDetail(outlineRadius);
      if(cityDetailEnabled){
        const landMask=buildMapDetail.createLandMask(mapDetail.countries);
        if(landMask)appearance.setMapLandMask(landMask);
      }
      mapDetail.outlines.setBorderOpacity(borderOpacity);
      globe.scene().add(mapDetail.outlines.group);
    }
    if(near&&!mapDetail)void loadMapDetail();
    const show=near&&!!mapDetail;
    const changed=show!==showingMapDetail;
    showingMapDetail=show;
    overviewOutlines.group.visible=!show;
    if(mapDetail)mapDetail.outlines.group.visible=show;
    updatePlateOpacity();
    if(changed){
      paintSelection();
      if(syncCountryLabel())updateCityMarkers();
      repaint();
    }
  };
  let mapTilesVisible=false;
  let terrainRevealStart=0;
  let terrainRevealFrame:number|undefined;
  const updateTerrainBlend=(altitude:number)=>{
    const zoom=Math.max(0,Math.min(1,(.34-altitude/cityDetailScale)/.13));
    const visible=cityDetailEnabled&&mapTilesVisible;
    const reveal=reducedMotion.matches?1:Math.min(1,(performance.now()-terrainRevealStart)/420);
    appearance.setMapBlend(visible?.9*zoom*zoom*(3-2*zoom)*reveal:0);
    if(visible&&reveal<1&&terrainRevealFrame===undefined){
      terrainRevealFrame=requestAnimationFrame(()=>{
        terrainRevealFrame=undefined;
        updateTerrainBlend(globe.pointOfView().altitude);
      });
    }
  };
  let labelsNeedLayout=false;
  const updateCityDetail=(pose=globe.pointOfView())=>{
    if(pendingFocus)return;
    syncRenderResolution(pose.altitude);
    if(cityDetail){
      const moving=gestureAltitude!==undefined;
      const camera=globe.camera() as PerspectiveCamera;
      cityDetail.update(pose,active&&cityDetailEnabled&&!document.hidden&&!contextLost,moving,
        {aspect:camera.aspect,fov:camera.fov});
      let densityBand=0;
      for(const [index,kind] of labelKinds.entries()){
        const opacity=Math.round(cityDetail.labelOpacity(kind,pose.altitude)*32)/32;
        if(labelOpacityValues[index]!==opacity){
          labelOpacityValues[index]=opacity;
          labelCounts[index]=fadeFloors[index].filter(floor=>opacity>floor).length;
          host.style.setProperty(`--map-label-${kind}`,String(opacity));
        }
        densityBand=densityBand*32+labelCounts[index];
      }
      if(densityBand!==labelDensityBand){
        labelDensityBand=densityBand;
        labelsNeedLayout=true;
      }
      if(labelsNeedLayout&&(!moving||performance.now()-lastLabelLayout>=120))updateCityMarkers();
      return;
    }
    if(!cityDetailEnabled||!active||document.hidden||pose.altitude>=.66*cityDetailScale||loadingCityDetail)return;
    loadingCityDetail=true;
    void import('./city-detail').then(({createCityDetail})=>{
      cityDetail=createCityDetail(globe.getGlobeRadius()*(1+mapSurfaceAltitude),cityDetailScale,(labels,loaded)=>{
        cityLabels=labels;
        if(loaded&&!mapTilesVisible)terrainRevealStart=performance.now();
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
  const syncGestureSpeed=(altitude:number)=>{
    const distance=Math.max(0,altitude);
    const precision=.55+.45*distance/(distance+.18);
    // OrbitControls zooms the distance to the center, so compensate for the
    // much smaller distance to the visible surface in close views.
    const surfaceFactor=distance/(1+distance);
    const pinch=touchPointers.size>=2;
    const zoomLimit=pinch?(touchFirst?.52:.38):(touchFirst?.81:.66);
    controls.zoomSpeed=zoomLimit*surfaceFactor*precision;
    controls.rotateSpeed=distance*.17*precision;
  };
  let cameraUpdateFrame:number|undefined;
  globe.onZoom(({altitude,lat,lng})=>{
    // Blend the framing correction out as the user pans or zooms away.
    const fitted=countryView?.pose;
    if(!pendingFocus&&fitted?.roll&&levelFrame===undefined){
      const movement=Math.hypot(lat-fitted.lat,MathUtils.euclideanModulo(lng-fitted.lng+180,360)-180,
        60*Math.log(altitude/fitted.altitude));
      const roll=fitted.roll*(1-MathUtils.smootherstep(movement,0,40));
      if(roll||cameraRoll)orientCamera(roll);
    }
    // OrbitControls updates this value itself, so set it before the next input event.
    syncGestureSpeed(altitude);
    layoutLockedCountryLabel();
    if(cameraUpdateFrame!==undefined)return;
    cameraUpdateFrame=requestAnimationFrame(()=>{
      cameraUpdateFrame=undefined;
      if(contextLost)return;
      const pose=globe.pointOfView();
      updateMapDetail(pose.altitude);
      updateTerrainBlend(pose.altitude);
      if(cityDetailEnabled){
        if(pose.altitude<=.5)controls.autoRotate=false;
        updateCityDetail(pose);
      }
    });
  });
  const atCountryView=()=>{
    if(!countryView||pendingFocus)return false;
    const current=globe.pointOfView(),{pose}=countryView;
    return Math.abs(current.altitude-pose.altitude)<1e-5&&Math.abs(current.lat-pose.lat)<1e-5&&
      Math.abs(current.lng-pose.lng)<1e-5;
  };
  const resize=()=>{
    const width=host.clientWidth,height=host.clientHeight;
    if(width<=0||height<=0)return;
    if(width!==lastWidth||height!==lastHeight){
      // A mobile toolbar resize can follow keyboard dismissal even after the
      // overlay closes. Only the first layout should choose the starting longitude.
      const center=lastWidth?globe.pointOfView():{lat:22,lng:85};
      lastWidth=width;lastHeight=height;
      globe.width(width).height(height);paintStars();
      if(untouched)setCameraPose({lat:center.lat,lng:center.lng,altitude:overviewAltitude(width,height)});
      else if(countryView?.polygon&&lockedCountryLabel&&gestureAltitude===undefined){
        const {pose,polygon}=countryView;
        // Refit on rotation or a toolbar resize only while the camera is still at its automatic fit.
        if(pendingFocus===pose||atCountryView()){
          Object.assign(pose,countryFocusPose(polygon));
          syncCountryLabel();
          if(!pendingFocus){setCameraPose(pose);emit('cameraChanged',{...pose});}
          updateCityMarkers();
        }
      }
      if(cityArea){syncCityLabel();updateCityMarkers();}
      updateMapDetail(globe.pointOfView().altitude);
    }
    syncRenderResolution(globe.pointOfView().altitude);
    layoutLockedCountryLabel();
    repaint();
  };
  window.addEventListener('resize',()=>{resize();syncAnimation();});resize();
  new ResizeObserver(()=>{resize();syncAnimation();}).observe(host);
  const stopFlight=()=>{
    if(focusFrame!==undefined)cancelAnimationFrame(focusFrame);
    focusFrame=undefined;
    pendingFocus=undefined;
    if(queuedBoundary)setCityArea(queuedBoundary);
  };
  const finishFocus=(animated=false)=>{
    if(!pendingFocus)return;
    if(!animated)setCameraPose(pendingFocus);
    stopFlight();
    syncAnimation();
    updateMapDetail(globe.pointOfView().altitude);
    updateCityDetail();
    if(cityLabels.length)updateCityMarkers();
    if(!animated&&!contextLost)globe.renderer().render(globe.scene(),globe.camera());
    emit('cameraChanged',{...globe.pointOfView(),...(locatedPlace?.kind==='city'&&locatedCityLabel?
      {focusedCityId:locatedPlace.id,cityLabel:locatedCityLabel}:{})});
  };
  const cancelFocus=()=>{
    pendingCountryLookup=undefined;
    if(!pendingFocus)return;
    stopFlight();
    if(!countryView?.pose.roll)returnToNorth();
    syncAnimation();
    updateMapDetail(globe.pointOfView().altitude);
    updateCityDetail();
  };
  const focusCamera=(pov:CameraPose,duration=850)=>{
    if(focusFrame!==undefined)cancelAnimationFrame(focusFrame);
    stopLeveling();
    pendingFocus=pov;
    syncAnimation();
    // Flush the previous gesture's inertia before applying the first pose.
    controls.update();
    if(!active||covered||reducedMotion.matches){finishFocus();return;}
    const start=globe.pointOfView();
    const startRoll=cameraRoll;
    const lngDelta=MathUtils.euclideanModulo(pov.lng-start.lng+180,360)-180;
    const distance=Math.hypot(pov.lat-start.lat,lngDelta*Math.cos((start.lat+pov.lat)*Math.PI/360));
    // Pull back when crossing a large distance between two close-up views.
    const lift=Math.max(0,Math.min(1.6,distance*Math.PI/180)-Math.max(start.altitude,pov.altitude));
    const started=performance.now();
    let elapsed=0,delay=0;
    const step=(now:number)=>{
      if(covered||reducedMotion.matches){finishFocus();return;}
      // Absorb an isolated stall (e.g. keyboard dismissal) without stretching
      // the flight indefinitely on a consistently slow renderer.
      const wallTime=now-started;
      delay=Math.min(150,Math.max(delay,wallTime-elapsed-duration/10));
      elapsed=Math.max(0,wallTime-delay);
      if(elapsed>=duration){
        setCameraPose(pov);
        // Present the destination before triangulating the city and loading tiles.
        focusFrame=requestAnimationFrame(()=>finishFocus(true));
        return;
      }
      const t=MathUtils.smootherstep(elapsed,0,duration);
      setCameraPose({
        roll:MathUtils.lerp(startRoll,pov.roll??0,t),
        lat:MathUtils.lerp(start.lat,pov.lat,t),
        lng:start.lng+lngDelta*t,
        altitude:MathUtils.lerp(start.altitude,pov.altitude,t)+4*lift*t*(1-t),
      });
      focusFrame=requestAnimationFrame(step);
    };
    focusFrame=requestAnimationFrame(step);
  };
  const metrics=document.createElement('canvas').getContext('2d');
  function labelView(){
    return {width:lastWidth,height:lastHeight,fov:(globe.camera() as PerspectiveCamera).fov,
      surfaceAltitude:markerAltitude()};
  }
  function textWidth(name:string,size:number,weight:number){
    if(!metrics)return Array.from(name).length*size;
    metrics.font=weight+' '+size+'px system-ui,sans-serif';
    // Some WebViews measure fallback CJK glyphs before the system font loads.
    const han=name.match(/\p{Script=Han}/gu)?.length??0;
    return Math.max(han*size,metrics.measureText(name).width);
  }
  // Keep names on one line at their normal size, even for narrow islands.
  // Only the edge of the screen can constrain typography.
  function labelMetrics(name:string,size:number,weight:number){
    const available=Math.max(1,lastWidth-40);
    const fontSize=Math.max(11,Math.min(size,Math.floor(size*available/Math.max(1,textWidth(name,size,weight)))));
    return {fontSize,width:Math.min(available,textWidth(name,fontSize,weight))};
  }
  function syncCityLabel(){
    if(!cityPose||!cityArea||locatedPlace?.kind!=='city')return;
    const appearance=cityDetailEnabled?locatedCityLabel:undefined;
    const name=placeText(appearance?.name,cityLabelLocale)||placeText(locatedPlace.name,cityLabelLocale)||locatedPlace.name.en;
    const kind=appearance?.kind;
    const size=kind==='capital'||kind==='city'?16:kind==='district'?11:12;
    const coast=cityCoasts[locatedPlace.id as keyof typeof cityCoasts];
    const {fontSize,width}=labelMetrics(name,size,kind==='district'?550:700);
    // The anchor is the dot, with text underneath, except for districts.
    const half=fontSize*1.25/2+2;
    const box=kind==='district'?{width,above:half,below:half}:
      {width,above:6,below:(kind==='capital'?9:7)+2*half};
    const point=placeLandLabel(cityArea.geometry,cityPose,labelView(),fontSize,box,{coast});
    // Reuse the original marker when the boundary does not change its layout.
    const moved=point&&(Math.abs(point.lat-locatedPlace.lat)>1e-7||
      Math.abs(point.lng-locatedPlace.lng)>1e-7||point.fontSize!==size);
    cityMarker=moved?{...locatedPlace,...point}:undefined;
  }
  function syncCountryLabel(){
    if(!lockedCountryLabel||!countryView?.polygon)return false;
    const {pose,polygon}=countryView;
    const land=visibleCountry(polygon);
    const name=placeText(lockedCountryLabel,cityLabelLocale);
    const {width,fontSize}=labelMetrics(name,17,750);
    const view=labelView();
    const point=placeCountryLabel(land,pose,view,fontSize,width,countryAt);
    const [lng,lat]=point?[point.lng,point.lat]:countryLabelPosition(land.geometry,[pose.lng,pose.lat]);
    if(lat===lockedCountryLabel.lat&&lng===lockedCountryLabel.lng&&fontSize===lockedCountryLabel.fontSize)return false;
    lockedCountryLabel={...lockedCountryLabel,lat,lng,fontSize};
    return true;
  }
  const setLockedCountryLabel=(name:string,lat:number,lng:number,known?:Place,geoId?:string|number)=>{
    const atlasName=countryLabelsZh[String(geoId??name)];
    const catalogName=known?.name.zh;
    const zh=catalogName&&/\p{Script=Han}/u.test(catalogName)?catalogName:atlasName||catalogName||name;
    lockedCountryLabel={kind:'locked-country',lat,lng,zh,en:known?.name.en||name};
    syncCountryLabel();
  };
  const updateCityMarkers=()=>{
    labelsNeedLayout=false;
    lastLabelLayout=performance.now();
    const polygon=countries.features.find(feature=>countryKey(feature)===focusedCountryId);
    const name=clean(String(polygon?.properties?.name||''));
    const countryId=focusedCatalogCountryId||catalogCountry(name)?.id;
    // Copy records so the renderer's object references never enter bridge payloads.
    const markers=countryId&&!cityDetailEnabled?places.filter(p=>p.kind==='city'&&p.parentId===countryId):[];
    if(locatedPlace&&locatedPlace.kind!=='country')markers.unshift(cityMarker??locatedPlace);
    // Keep the same city marker selectable after unlock, even if the next tiles omit its label.
    const visibleUnlockedCity=cityDetailEnabled&&globe.pointOfView().altitude<=regionalDetailAltitude?unlockedCity?.marker:undefined;
    if(visibleUnlockedCity)markers.unshift(visibleUnlockedCity);
    const altitude=markerAltitude();
    const occupied=markers.map(place=>globe.getScreenCoords(place.lat,place.lng,altitude));
    const names=new Set(markers.map(place=>(cityDetailEnabled&&placeText(locatedCityLabel?.name,cityLabelLocale))||placeText(place.name,cityLabelLocale)));
    const labeledCities=new Set(markers.map(place=>place.id));
    if(lockedCountryLabel)names.add(placeText(lockedCountryLabel,cityLabelLocale));
    const remaining=labelCounts.slice();
    // Keep city names available while the first tiles load or when the source is unavailable.
    const hasTileCities=cityLabels.some(label=>label.kind==='capital'||label.kind==='city'||label.kind==='regional');
    const matchedCities=countryId?new Set(cityLabels
      .filter(label=>labelCounts[labelKinds.indexOf(label.kind)]>0).map(label=>matchCatalogCity(label)?.id)):undefined;
    const fallback:CityLabel[]=labelCounts[labelKinds.indexOf('city')]>0&&(countryId||!hasTileCities)
      ?places.filter(place=>place.kind==='city'&&(!countryId||place.parentId===countryId&&!matchedCities?.has(place.id))).map(place=>{
        let label=catalogCityLabels.get(place);
        const name=seenCityLabels.get(place.id)?.name||place.name;
        if(!label||label.zh!==name.zh||label.en!==name.en){
          label={lat:place.lat,lng:place.lng,zh:name.zh,en:name.en,kind:'city',rank:Infinity};
          catalogCityLabels.set(place,label);
        }
        return label;
      })
      :[];
    const nearby=fallback.length?[...cityLabels,...fallback]:cityLabels;
    const labels=nearby.slice().sort((a,b)=>labelKinds.indexOf(a.kind)-labelKinds.indexOf(b.kind)||a.rank-b.rank);
    const floors=new Map<CityLabel,number>();
    const visibleLabels=labels.filter(label=>{
      const kind=labelKinds.indexOf(label.kind);
      if(!remaining[kind])return false;
      const name=placeText(label,cityLabelLocale);
      if(names.has(name))return false;
      const matched=matchCatalogCity(label);
      if(matched&&labeledCities.has(matched.id))return false;
      const screen=globe.getScreenCoords(label.lat,label.lng,altitude);
      if(screen.x<8||screen.y<12||screen.x>lastWidth-8||screen.y>lastHeight-12)return false;
      if(occupied.some(other=>Math.abs(other.x-screen.x)<54&&Math.abs(other.y-screen.y)<22))return false;
      occupied.push(screen);
      names.add(name);
      if(matched&&(label.kind==='capital'||label.kind==='city'||label.kind==='regional'||label.kind==='district')){
        labeledCities.add(matched.id);
        seenCityLabels.set(matched.id,{name:{zh:label.zh,en:label.en},kind:label.kind});
      }
      floors.set(label,fadeFloors[kind][labelCounts[kind]-remaining[kind]]);
      remaining[kind]--;
      return true;
    });
    const localizedLabels=[...markers,...visibleLabels,...(lockedCountryLabel?[lockedCountryLabel]:[])].map(label=>{
      const existing=renderedLabels.get(label);
      const record=existing||{...label};
      if(!existing)renderedLabels.set(label,record);
      const floor=floors.get(label as CityLabel);
      if(floor!==undefined){
        const fade=labelFades.get(record);
        if(!fade)labelFades.set(record,{floor});
        else if(fade.floor!==floor){
          fade.floor=floor;
          fade.element?.style.setProperty('--map-label-floor',String(floor));
        }
      }
      return record;
    });
    globe.htmlElementsData(localizedLabels);
    layoutLockedCountryLabel();
  };
  const clearCountryFocus=()=>{
    pendingCountryLookup=undefined;
    if(focusedCountryId===undefined&&!focusedLocalPlace){
      emit('cameraChanged',{...globe.pointOfView(),centerCountry:null});
      return;
    }
    cancelFocus();
    focusedCountryId=undefined;
    focusedCatalogCountryId=undefined;
    returnToNorth();
    countryView=undefined;
    lockedCountryLabel=undefined;
    focusedLocalPlace=false;
    // Keep the exact visible marker for a seamless unlock, but send the
    // catalogue coordinates (not the typographic offset) on the next tap.
    unlockedCity=locatedPlace?.kind==='city'?{place:locatedPlace,marker:cityMarker??locatedPlace}:undefined;
    setCityArea();
    locatedPlace=undefined;
    updateCityMarkers();
    highlight();
    syncAnimation();
    emit('cameraChanged',{...globe.pointOfView(),cityAreaActive:false,centerCountry:null});
  };
  const countryFocusPose=(polygon:Feature<Geometry>,fallback?:[number,number])=>{
    const fov=(globe.camera() as PerspectiveCamera).fov;
    const defaultAltitude=framedAltitude(lastWidth,lastHeight,1.45);
    const sameCountry=(feature:Feature<Geometry>)=>countryKey(feature)===countryKey(polygon);
    const overview=countries.features.find(sameCountry)??polygon;
    // Use a stable outline even if the detailed atlas arrives during the flight.
    const radius=globe.getGlobeRadius();
    const frame=countryFrame(overview.geometry,{
      width:lastWidth,height:lastHeight,fov,surfaceAltitude:mapSurfaceAltitude,
      minAltitude:Math.max(.024,controls.minDistance/radius-1),maxAltitude:controls.maxDistance/radius-1,
    });
    if(frame)return frame;
    const [lng,lat]=fallback??geoCentroid(overview);
    return {lat,lng,altitude:defaultAltitude};
  };
  const countryAt=({lng,lat}:{lng:number;lat:number})=>{
    const features=showingMapDetail&&mapDetail?mapDetail.countries.features:countries.features;
    return features.find(feature=>geoContains(feature,[lng,lat]));
  };
  function catalogCountry(name:string){
    const key=clean(name);
    return key?places.find(p=>p.kind==='country'&&[p.name.en,...(p.aliases??[])].some(alias=>clean(alias)===key)):undefined;
  }
  const chooseCountry=(polygon:Feature<Geometry>)=>{
    pendingCountryLookup=undefined;
    const name=String(polygon.properties?.name||'');
    const known=catalogCountry(name);
    const target=countryFocusPose(polygon);
    // A projected center may fall between islands. Keep a land coordinate for the place payload.
    const [lng,lat]=countryCenter(polygon.geometry)??[target.lng,target.lat];
    const countryId=countryKey(polygon);
    const alreadyFocused=focusedCountryId===countryId;
    const locatedCountry=alreadyFocused&&locatedPlace?.kind==='country'?locatedPlace:undefined;
    unlockedCity=undefined;
    locatedPlace=undefined;
    if(focusedLocalPlace)emit('cameraChanged',{...globe.pointOfView(),cityAreaActive:false});
    setCityArea();
    focusedCountryId=countryId;
    focusedCatalogCountryId=known?.id;
    countryView={polygon,pose:target};
    focusedLocalPlace=false;
    highlight(known,String(polygon.id??''));
    // A land tap first brings that country into view. Only another tap on the
    // same country opens details; changing countries starts with a fresh focus.
    if(!alreadyFocused)setLockedCountryLabel(name,target.lat,target.lng,known,polygon.id);
    const place=locatedCountry??known;
    const selection=place?{place}:{geoId:String(polygon.id??''),geoName:name,geoNameZh:lockedCountryLabel?.zh??name,lat,lng};
    if(!alreadyFocused){
      emit('countryLocked',selection);
      updateCityMarkers();focusCamera(target);return;
    }
    // Settle on the target before opening the sheet, including rapid repeat taps.
    focusCamera(target);finishFocus();
    emit('placeSelected',selection);
  };
  // A rotating camera can outpace the library's cached hover hit. Resolve each
  // stationary tap from the visible camera in the pointer event itself.
  let tap:{id:number;x:number;y:number}|null=null;
  let rotated=false;
  const pointers=new Set<number>();
  host.addEventListener('pointerdown',event=>{
    if(!active||(event.target as Element).closest('.city-marker'))return;
    pointers.add(event.pointerId);
    if(event.pointerType==='touch'){
      touchPointers.add(event.pointerId);
      if(touchPointers.size===2)syncGestureSpeed(globe.pointOfView().altitude);
    }
    tap=pointers.size===1?{id:event.pointerId,x:event.clientX,y:event.clientY}:null;
    if(pointers.size>1){rotated=false;cancelFocus();}
  },{capture:true});
  host.addEventListener('pointermove',event=>{
    if(tap&&Math.hypot(event.clientX-tap.x,event.clientY-tap.y)>7){rotated=true;tap=null;cancelFocus();}
  },{capture:true});
  const releasePointer=(id:number)=>{
    pointers.delete(id);
    if(touchPointers.delete(id)&&touchPointers.size===1)syncGestureSpeed(globe.pointOfView().altitude);
  };
  host.addEventListener('pointercancel',event=>{releasePointer(event.pointerId);tap=null;rotated=false;},{capture:true});
  host.addEventListener('pointerup',event=>{
    releasePointer(event.pointerId);const pressed=tap;tap=null;
    // A deliberate drag sets the browsing context without locking the camera.
    // Ambient rotation and automatic camera animations must not change the feed.
    if(rotated&&pointers.size===0){
      rotated=false;
      if(active){
        const pose=globe.pointOfView();
        // The camera always looks at the origin, so the pose is the center hit.
        const geoName=String(countryAt(pose)?.properties?.name||'');
        const centerCity=locatedPlace?.kind==='city'&&cityArea&&cityContains(cityArea.geometry,pose.lng,pose.lat)
          ?locatedPlace:undefined;
        emit('cameraChanged',{...pose,centerCountry:catalogCountry(geoName)??null,centerCity});
      }
      return;
    }
    if(!active||!pressed||pressed.id!==event.pointerId||Math.hypot(event.clientX-pressed.x,event.clientY-pressed.y)>7)return;
    const rect=host.getBoundingClientRect();
    const x=event.clientX-rect.left,y=event.clientY-rect.top;
    // Hit the displayed name, which may be offset from the camera for island groups.
    if(countryView&&atCountryView()){
      const label=host.querySelector<HTMLElement>('[data-kind="locked-country"]')?.getBoundingClientRect();
      if(label&&label.width&&event.clientX>=label.left&&event.clientX<=label.right&&
         event.clientY>=label.top&&event.clientY<=label.bottom){
        if(countryView.polygon){chooseCountry(countryView.polygon);return;}
        if(locatedPlace?.kind==='country'){finishFocus();emit('placeSelected',{place:locatedPlace});return;}
      }
    }
    if(cityDetailEnabled){
      for(const label of Array.from(host.querySelectorAll<HTMLButtonElement>('button[data-map-city]'))){
        const bounds=label.getBoundingClientRect();
        if(bounds.width&&bounds.height&&event.clientX>=bounds.left&&event.clientX<=bounds.right&&
          event.clientY>=bounds.top&&event.clientY<=bounds.bottom&&getComputedStyle(label).visibility==='visible'&&
          Number(getComputedStyle(label).opacity)>.1){
          selectPlace(label.dataset.mapCity!);
          return;
        }
      }
      if(focusedLocalPlace||globe.pointOfView().altitude<=regionalDetailAltitude){
        const coords=globe.toGlobeCoords(x,y);
        // Small countries can be framed at regional zoom. Their second tap still
        // opens the country, while zooming in further enables city hit testing.
        if(coords&&!focusedLocalPlace&&countryView&&
          globe.pointOfView().altitude>=countryView.pose.altitude*.95){
          const locked=countryAt(coords);
          if(locked&&countryKey(locked)===focusedCountryId){chooseCountry(locked);return;}
        }
        if(coords)emit('cityAreaTapped',{...coords,focusedCity:locatedPlace?.kind==='city'?locatedPlace:undefined,
          focusedAreaReady:!!cityArea,focusedLocalPlace});
        else if(focusedLocalPlace)clearCountryFocus();
        return;
      }
    }
    const coords=globe.toGlobeCoords(x,y);
    if(!coords){clearCountryFocus();return;}
    const polygon=countryAt(coords);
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
      if(cityLabels.length||unlockedCity)updateCityMarkers();
      const pose=globe.pointOfView();
      emit('cameraChanged',{...pose});
    },cityDetailEnabled?160:400);
  });
  const receive=(command:GlobeCommand,detailRequested=false)=>{
    if(!command||command.bridgeVersion!==1||!command.data)return;
    const d=command.data;
    if(command.event==='setMarkers'){
      if(Array.isArray(d.places)){
        places=(d.places as Place[]).filter(p=>p&&typeof p.id==='string'&&Number.isFinite(p.lat)&&Number.isFinite(p.lng));
        catalogCitiesByName.clear();
        cityMatches=new WeakMap();
        for(const place of places){
          if(place.kind!=='city')continue;
          const names=new Set([place.name.zh,place.name.en,...(place.aliases||[])].map(cityNameKey));
          for(const key of names){
            if(!key)continue;
            const matches=catalogCitiesByName.get(key);
            if(matches)matches.push(place);
            else catalogCitiesByName.set(key,[place]);
          }
        }
        renderedLabels=new WeakMap();
      }
      const layoutChanged=d.locale!==cityLabelLocale||cityDetailEnabled!==(d.cityDetail===true);
      if(isTranslationLocale(d.locale)&&d.locale!==cityLabelLocale){
        cityLabelLocale=d.locale;
        localizeGlobe();
        // Globe.gl creates each text element only once per data record.
        renderedLabels=new WeakMap();
        repaint();
      }
      cityDetailEnabled=d.cityDetail===true;
      if(layoutChanged){syncCountryLabel();syncCityLabel();}
      controls.minDistance=globe.getGlobeRadius()*(cityDetailEnabled?1.019:1.035);
      updateCityMarkers();
      syncAnimation();
    }
    if(command.event==='focusPlace'){
      const p=d.place as Place|undefined;
      if(p&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)){
        const area=d.area as typeof cityArea;
        const boundary=p.kind!=='country'&&(area?.geometry?.type==='Polygon'||area?.geometry?.type==='MultiPolygon')?area:undefined;
        if(d.updateCityAreaOnly===true){
          if(focusedLocalPlace&&locatedPlace?.id===p.id){
            if(pendingFocus)queuedBoundary=boundary;
            else if(boundary!==cityArea){setCityArea(boundary);repaint();}
          }
          return;
        }
        pendingCountryLookup=undefined;
        const polygon=highlight(boundary||p.kind!=='country'&&d.locateOnly===true?undefined:p);
        if(p.kind==='country'&&!polygon&&!buildMapDetail&&!detailRequested){
          // Some smaller countries are only present in the detailed atlas.
          pendingCountryLookup=command;
          void loadMapDetail().then(()=>{
            if(pendingCountryLookup===command)receive(command,true);
          });
          return;
        }
        untouched=false;
        unlockedCity=undefined;
        setCityArea();
        queuedBoundary=boundary;
        focusedCountryId=p.kind==='country'?(polygon?countryKey(polygon):p.id):undefined;
        focusedCatalogCountryId=p.kind==='country'?p.id:undefined;
        const countryPose=p.kind==='country'?(polygon?countryFocusPose(polygon,[p.lng,p.lat]):{
          lat:p.lat,lng:p.lng,altitude:framedAltitude(lastWidth,lastHeight,1.45),
        }):undefined;
        countryView=countryPose?{polygon,pose:countryPose}:undefined;
        if(countryPose){
          setLockedCountryLabel(String(polygon?.properties?.name||p.name.en),countryPose.lat,countryPose.lng,p,polygon?.id);
          emit('countryLocked',{place:p});
        }else lockedCountryLabel=undefined;
        focusedLocalPlace=p.kind!=='country';
        locatedCityLabel=p.kind==='city'?
          (d.cityLabel as CityMapLabel|undefined)??seenCityLabels.get(p.id)??{name:p.name,kind:'city'}:undefined;
        if(locatedCityLabel)seenCityLabels.set(p.id,locatedCityLabel);
        locatedPlace=d.locateOnly===true?p:undefined;
        cityPose=undefined;
        updateCityMarkers();
        const bounds=d.bounds as [[number,number],[number,number]]|undefined;
        if(bounds&&p.kind==='city'){
          const [[west,south],[east,north]]=bounds;
          const lat=d.centerOnPlace===true?p.lat:(south+north)/2;
          const lng=d.centerOnPlace===true?p.lng:(west+east)/2;
          const fov=(globe.camera() as PerspectiveCamera).fov;
          const span=2*Math.max(Math.abs(south-lat),Math.abs(north-lat),
            Math.max(Math.abs(west-lng),Math.abs(east-lng))*Math.cos(lat*Math.PI/180)*lastHeight/Math.max(lastWidth,1));
          const altitude=Math.max(.024,span*Math.PI/180/(1.35*Math.tan(fov*Math.PI/360)));
          cityPose={lat,lng,altitude};
          focusCamera(cityPose);
        }else if(countryPose)focusCamera(countryPose);
        else{
          const altitude=d.keepZoom===true?
            Math.min(globe.pointOfView().altitude,.065):d.locateOnly===true?.056:.65;
          cityPose={lat:p.lat,lng:p.lng,altitude};
          focusCamera(cityPose,d.keepZoom===true?550:850);
        }
      }
    }
    if(command.event==='clearCountryFocus')clearCountryFocus();
    if(command.event==='restoreCamera'&&Number.isFinite(d.lat)&&Number.isFinite(d.lng)&&Number.isFinite(d.altitude)){
     pendingCountryLookup=undefined;
     untouched=false;
     const pose={lat:Number(d.lat),lng:Number(d.lng),altitude:Number(d.altitude)};
     if(d.animated===true&&active&&!reducedMotion.matches){focusCamera(pose,450);return;}
     stopFlight();
     if(cityDetailEnabled){
      // Clear rotation still queued by OrbitControls before moving to a known map center.
      controls.autoRotate=false;
      controls.enableDamping=false;
      controls.update();
     }
     setCameraPose(pose);syncAnimation();
     updateMapDetail(globe.pointOfView().altitude);
     updateCityDetail();
     // A restored view must land immediately, even while the animation loop is
     // paused, so hit-testing and the visible frame both use the settled camera.
     if(!contextLost)globe.renderer().render(globe.scene(),globe.camera());}
    if(command.event==='setActive'){
      const wasActive=active;
      active=d.active!==false;
      // Search only covers the scene. Pause rotation without discarding loaded
      // tiles, canceling their requests or reinitializing the camera on return.
      covered=d.covered===true;
      controls.enabled=active&&!covered&&!contextLost;
      document.documentElement.classList.toggle('globe-idle',!active||covered);
      if(active!==wasActive){
        setTwinkleVisible(active);
        if(active)resize();
        else{finishFocus();tap=null;pointers.clear();touchPointers.clear();}
        updateCityDetail();
      }
      syncAnimation();
    }
    if(command.event==='setTheme')document.documentElement.dataset.theme=String(d.theme||'ocean');
  };
  updateCityMarkers();
  window.YoTripGlobe={receive,get ready(){return texturesReady&&!contextLost;}};
  // Older host tabs can still load the independently refreshed globe frame.
  window.OurworldGlobe=window.YoTripGlobe;
  window.addEventListener('message',e=>{if(e.source===window.parent&&(e.origin===window.location.origin||e.origin==='null'))receive(e.data);});
  const resumeView=()=>{if(document.hidden)return;resize();syncAnimation();};
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){syncAnimation();updateCityDetail();}
    else resumeView();
  });
  window.addEventListener('pageshow',resumeView);
  window.addEventListener('focus',resumeView);
  const material=globe.globeMaterial() as MeshPhongMaterial;
  const textureLoader=new TextureLoader();
  let fullDayLoaded=false,upgradeStarted=false;
  const useDayTexture=(texture:Texture)=>{
    const previous=material.map;
    material.map=texture;
    material.color.set(0xffffff);
    texture.colorSpace=SRGBColorSpace;
    texture.anisotropy=Math.min(globe.renderer().capabilities.getMaxAnisotropy(),4);
    if(!previous)material.needsUpdate=true;
    previous?.dispose();
    repaint();
  };
  const upgradeTextures=()=>{
    if(upgradeStarted||!progressiveTextures)return;
    upgradeStarted=true;
    const upgrade=(url:string,apply:(texture:Texture)=>void)=>{
      const load=()=>textureLoader.loadAsync(url).then(apply);
      void load().catch(()=>window.setTimeout(()=>{void load().catch(()=>{});},2000));
    };
    if(!fullDayLoaded)upgrade(fullDayUrl,useDayTexture);
    upgrade(reliefUrl,texture=>{
      material.bumpMap=texture;
      texture.anisotropy=Math.min(globe.renderer().capabilities.getMaxAnisotropy(),4);
      material.bumpScale=.6;
      material.needsUpdate=true;
      repaint();
    });
  };
  const announceReady=(recovered=false)=>{
    document.getElementById('boot')?.classList.add('done');
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(contextLost)return;
      emit('rendererReady',{version:1,style:'blue-marble',borders:true,texturesReady:true,textureCount:2,
        loadedTextureCount:material.bumpMap?2:1,lighting:'uniform-view-relative',clouds:'baked',dayNight:false,recovered});
      upgradeTextures();
    }));
  };
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault();contextLost=true;controls.enabled=false;
    finishFocus();tap=null;pointers.clear();touchPointers.clear();
    syncAnimation();updateCityDetail();
    document.getElementById('boot')?.classList.remove('done');
    clearTimeout(recoveryTimer);recoveryTimer=window.setTimeout(()=>{
      if(contextLost)emit('rendererError',{message:'WebGL context recovery timed out',recoverable:true});
    },5000);
  });
  canvas.addEventListener('webglcontextrestored',()=>{
    contextLost=false;clearTimeout(recoveryTimer);configureRenderer();
    appearance.configure(material,globe.renderer().capabilities.getMaxAnisotropy());
    controls.enabled=active&&!covered;resize();syncAnimation();
    if(texturesReady)announceReady(true);
  });
  const texturesAvailable=()=>{
    appearance.configure(material,globe.renderer().capabilities.getMaxAnisotropy());
    texturesReady=true;resize();
    syncAnimation();
    announceReady();
  };
  if(progressiveTextures){
    let day:Texture;
    try{
      day=await textureLoader.loadAsync(new URL('textures/earth-preview.jpg',document.baseURI).href);
    }catch{
      day=await textureLoader.loadAsync(fullDayUrl);
      fullDayLoaded=true;
    }
    useDayTexture(day);
    texturesAvailable();
  }else globe.onGlobeReady(texturesAvailable);
}
void mount().catch(error=>{
  document.getElementById('boot')?.classList.add('done');
  document.getElementById('fallback')!.style.display='block';emit('rendererError',{message:error instanceof Error?error.message:'WebGL unavailable'});
});
