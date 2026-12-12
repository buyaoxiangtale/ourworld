import {useLayoutEffect,useRef,type MouseEvent} from 'react';
import '../../../../../packages/globe/public/media-credits.css';
import {useApp} from '../../context';
import {useLoad} from '../../hooks';
import {ErrorBox,Loading} from '../../ui';

function preparePhotoCredits(document:Document,navigationLabel:string){
 const {body}=document;
 const title=body.querySelector(':scope > h1');
 if(!title)return;

 const main=document.createElement('main');
 main.className='credits-page';
 const hero=document.createElement('header');
 hero.className='credits-hero credits-hero-copy';
 hero.append(title,...body.querySelectorAll(':scope > p'));
 main.append(hero);

 const navigation=document.createElement('nav');
 navigation.className='credits-navigation';
 navigation.setAttribute('aria-label',navigationLabel);
 main.append(navigation);
 for(const [index,heading] of Array.from(body.querySelectorAll(':scope > h2')).entries()){
  const list=heading.nextElementSibling;
  if(list?.tagName!=='UL')continue;
  const section=document.createElement('section');
  section.id=`photo-credits-${index+1}`;
  section.className='credits-section';
  heading.id=`${section.id}-title`;
  section.setAttribute('aria-labelledby',heading.id);
  list.className='photo-credit-list';
  section.append(heading,list);
  main.append(section);

  const link=document.createElement('a');
  link.href='#'+section.id;
  link.textContent=heading.textContent;
  navigation.append(link);
 }
 return main;
}

const contentTags=new Set(['main','header','div','section','article','nav','h1','h2','h3','p','span','small','br','ul','li','a','img','details','summary']);
const contentAttributes=['class','id','lang','aria-label','aria-labelledby','alt','width','height'];

// Copy the attribution markup without importing page scripts or event handlers.
function copyCreditContent(node:Node,source:string):Node|null{
 if(node.nodeType===Node.TEXT_NODE)return document.createTextNode(node.textContent||'');
 if(!(node instanceof Element)||!contentTags.has(node.localName))return null;
 const element=document.createElement(node.localName);
 for(const name of contentAttributes){
  const value=node.getAttribute(name);
  if(value!==null)element.setAttribute(name,value);
 }
 if(element instanceof HTMLAnchorElement||element instanceof HTMLImageElement){
  const attribute=element instanceof HTMLAnchorElement?'href':'src';
  const value=node.getAttribute(attribute);
  if(value){
   const url=new URL(value,source);
   if(element instanceof HTMLAnchorElement&&value.startsWith('#'))element.setAttribute('href',value);
   else if(url.protocol==='https:'||url.protocol==='http:'){
    element.setAttribute(attribute,url.href);
    if(element instanceof HTMLAnchorElement){element.target='_blank';element.rel='noopener noreferrer';}
   }
  }
 }
 if(element.localName==='summary')element.tabIndex=0;
 for(const child of node.childNodes){
  const copy=copyCreditContent(child,source);
  if(copy)element.append(copy);
 }
 return element;
}

export function MediaCredits({kind,url}:{kind:'earth'|'photos';url:string}){
 const {t,locale}=useApp();
 const container=useRef<HTMLDivElement>(null);
 const resource=useLoad(async()=>{
  const response=await fetch(url,{signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error('Media credits unavailable');
  const parsed=new DOMParser().parseFromString(await response.text(),'text/html');
  if(kind==='earth'&&!locale.startsWith('zh')){
   for(const element of parsed.querySelectorAll<HTMLElement>('[data-en]'))element.textContent=element.dataset.en||'';
   for(const element of parsed.querySelectorAll<HTMLElement>('[data-en-label]'))element.setAttribute('aria-label',element.dataset.enLabel||'');
  }
  const main=kind==='earth'?parsed.querySelector('main.credits-page'):preparePhotoCredits(parsed,t('按照片类别查看','Browse photo categories'));
  const content=main&&copyCreditContent(main,response.url);
  if(!content)throw new Error('Media credits unavailable');
  return content;
 },[kind,url,locale]);
 useLayoutEffect(()=>{
  const element=container.current;
  if(resource.data&&element)element.replaceChildren(resource.data);
 },[resource.data,resource.loading,resource.error]);

 const jumpToSection=(event:MouseEvent<HTMLDivElement>)=>{
  const link=event.target instanceof Element?event.target.closest<HTMLAnchorElement>('a[href^="#"]'):null;
  const id=link?.getAttribute('href')?.slice(1);
  if(!id||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  const section=event.currentTarget.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
  const scroller=event.currentTarget.parentElement;
  if(!section||!scroller)return;
  event.preventDefault();
  scroller.scrollTop+=section.getBoundingClientRect().top-scroller.getBoundingClientRect().top-16;
  section.tabIndex=-1;
  section.focus({preventScroll:true});
 };

 if(resource.loading)return <Loading/>;
 if(resource.error)return <ErrorBox message={t('暂时无法加载素材署名','Media credits could not be loaded')} retry={resource.reload}/>;
 return <div ref={container} className="credits-document" lang={!locale.startsWith('zh')?'en':'zh-CN'} onClick={jumpToSection}/>;
}
