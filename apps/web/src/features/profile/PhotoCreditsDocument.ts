import creditsStyles from '../../../../../packages/globe/public/media-credits.css?raw';
import creditsTokens from '../../../../../packages/globe/public/starlight-tokens.css?raw';

export function preparePhotoCredits(document:Document,navigationLabel:string){
 const {body}=document;
 const title=body.querySelector(':scope > h1');
 if(!title||body.classList.contains('credits-document'))return;
 const stylesheet=document.createElement('style');
 stylesheet.textContent=creditsTokens+creditsStyles;
 document.head.append(stylesheet);
 body.classList.add('credits-document');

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
 body.prepend(main);
}
