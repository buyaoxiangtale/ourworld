import type {Translate} from '../../i18n';
import type {ProfileLayout} from '@yotrip/contracts';

type HobbyTuple=[string,string,string,string,string[]?];
export interface Hobby {id:string;emoji:string;zh:string;en:string;aliases:string[]}
interface HobbyGroup {id:string;zh:string;en:string;preview:number;items:Hobby[]}
const group=(id:string,zh:string,en:string,items:HobbyTuple[],preview=6):HobbyGroup=>({id,zh,en,preview,items:items.map(([id,emoji,zh,en,aliases=[]])=>({id,emoji,zh,en,aliases}))});
// Existing hobby IDs still identify the category for legacy photos.
const allHobbyGroups=[
 group('travel','旅行户外','Travel & outdoors',[
  ['city-walks','🚶','城市漫步','City walks',['Citywalk','散步','City walking']],
  ['hiking','🥾','徒步','Hiking',['爬山','登山']],
  ['camping','🏕️','露营','Camping'],
  ['road-trips','🚙','自驾旅行','Road trips',['自驾']],
  ['beaches','🏖️','海边','Beaches',['看海','海滩']],
  ['cycling','🚲','骑行','Cycling',['骑车']],
  ['sunrise-sunset','🌅','看日出日落','Sunrise & sunset',['日出','日落','夕阳']],
  ['rail-travel','🚆','火车旅行','Train travel',['坐火车','Rail travel']],
  ['travel','🌍','旅行','Travel',['旅游']],
  ['diving','🤿','潜水','Diving'],
  ['climbing','🧗','攀岩','Climbing'],
  ['skiing','⛷️','滑雪','Skiing'],
  ['birdwatching','🦜','观鸟','Birdwatching'],
  ['surfing','🏄','冲浪','Surfing'],
 ]),
 group('food','美食饮品','Food & drink',[
  ['food-spots','🍜','美食探店','Food spots'],
  ['coffee','☕','咖啡','Coffee',['咖啡馆']],
  ['cooking','🍳','烹饪','Cooking',['做饭','下厨']],
  ['baking','🥐','烘焙','Baking'],
  ['tea','🍵','茶','Tea',['喝茶','品茶']],
  ['street-food','🥟','街头美食','Street food',['小吃']],
  ['desserts','🍰','甜品','Desserts',['甜点']],
  ['barbecue','🍢','烧烤','Barbecue',['烤肉','BBQ']],
  ['wine','🍷','葡萄酒','Wine',['红酒']],
  ['vegetarian','🥗','素食','Vegetarian food'],
  ['seafood','🦐','海鲜','Seafood'],
 ]),
 group('arts','文化艺术','Arts & culture',[
  ['photography','📷','摄影','Photography',['拍照']],
  ['music','🎧','音乐','Music',['听歌']],
  ['films','🎬','电影','Films',['Movies']],
  ['reading','📚','阅读','Reading',['看书']],
  ['painting','🎨','绘画','Painting',['画画']],
  ['crafts','🧶','手工','Crafts'],
  ['musical-instruments','🎸','乐器演奏','Playing instruments',['乐器','弹琴','Playing music']],
  ['dance','💃','舞蹈','Dance',['跳舞']],
  ['writing','✍️','写作','Writing'],
  ['architecture','🏛️','建筑','Architecture'],
  ['design','✏️','设计','Design'],
  ['anime','🌸','动漫','Anime'],
  ['history','📜','历史','History'],
 ]),
 group('sports','运动健身','Sports & fitness',[
  ['running','🏃','跑步','Running',['慢跑','Jogging']],
  ['fitness','🏋️','健身','Fitness',['力量训练','Gym']],
  ['swimming','🏊','游泳','Swimming'],
  ['badminton','🏸','羽毛球','Badminton'],
  ['basketball','🏀','篮球','Basketball'],
  ['football','⚽','足球','Football',['Soccer']],
  ['tennis','🎾','网球','Tennis'],
  ['table-tennis','🏓','乒乓球','Table tennis'],
  ['volleyball','🏐','排球','Volleyball'],
  ['boxing','🥊','拳击','Boxing'],
  ['skating','🛼','轮滑','Skating'],
 ]),
 group('going-out','城市休闲','Things to do',[
  ['museums','🏛️','博物馆','Museums'],
  ['exhibitions','🖼️','看展','Exhibitions',['展览']],
  ['markets','🧺','逛市集','Visiting markets',['集市','跳蚤市场','Flea markets']],
  ['concerts','🎵','演唱会','Concerts',['音乐节','Live music']],
  ['theme-parks','🎡','游乐园','Theme parks'],
  ['karaoke','🎙️','唱歌','Karaoke',['KTV']],
  ['stand-up','🎤','脱口秀','Stand-up comedy'],
  ['thrifting','👜','淘二手货','Thrifting',['古着','二手店']],
  ['escape-rooms','🔑','密室逃脱','Escape rooms'],
  ['bars','🍺','酒吧','Bars'],
  ['parties','🕺','跳舞派对','Dance parties'],
  ['drive-in','🚗','汽车影院','Drive-in cinema'],
 ]),
 group('everyday','日常兴趣','Everyday interests',[
  ['pets','🐱','宠物','Pets',['养猫','养狗']],
  ['gaming','🎮','游戏','Gaming',['电子游戏','Video games']],
  ['board-games','🎲','桌游','Board games'],
  ['gardening','🪴','园艺','Gardening',['种花','养植物']],
  ['podcasts','🎙️','播客','Podcasts'],
  ['languages','🗣️','学语言','Learning languages'],
  ['puzzles','🧩','拼图','Jigsaw puzzles'],
  ['journaling','📔','手帐','Journaling',['手账','日记']],
  ['collecting','🎟️','收藏','Collecting'],
  ['shopping','🛍️','购物','Shopping'],
  ['technology','💻','科技','Technology'],
  ['coding','⌨️','编程','Coding'],
 ]),
 group('wellbeing','身心放松','Relaxation',[
  ['yoga','🧘‍♀️','瑜伽','Yoga'],
  ['meditation','🧘','冥想','Meditation'],
  ['pilates','🤸','普拉提','Pilates'],
  ['spa','🕯️','水疗','Spa'],
  ['skincare','🧴','护肤','Skincare'],
  ['slow-living','🌿','慢生活','Slow living'],
  ['tarot','🔮','塔罗牌','Tarot'],
  ['self-love','💖','自爱','Self-love'],
  ['new-things','🦋','尝试新事物','Trying new things'],
  ['self-care','🌼','自我照顾','Self-care'],
 ]),
 group('values','公益社区','Community & volunteering',[
  ['volunteering','🤝','志愿服务','Volunteering',['做义工','志愿者']],
  ['community','🏘️','社区活动','Community activities'],
  ['environment','🌱','环境保护','Environment',['环保']],
  ['animal-welfare','🐾','动物保护','Animal welfare'],
  ['development','🧑‍🤝‍🧑','社会性发展','Social development'],
  ['equality','⚖️','平等','Equality'],
  ['politics','🏛️','政治','Politics'],
  ['activism','✊','行动主义','Activism'],
  ['human-rights','⚖️','人权','Human rights'],
  ['mental-health','🧠','心理健康意识','Mental health awareness'],
 ]),
];
const retiredHobbyIds=new Set([
 'development','equality','politics','activism','human-rights','mental-health','self-love','new-things','self-care',
]);
export const HOBBY_GROUPS=allHobbyGroups.map(group=>({...group,items:group.items.filter(item=>!retiredHobbyIds.has(item.id))}));
export const normalizeHobby=(value:string)=>value.normalize('NFKD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase().replace(/\s+/g,' ').trim();
const allHobbies=allHobbyGroups.flatMap(group=>group.items);
const categoryByHobbyId=new Map(allHobbyGroups.flatMap(group=>group.items.map(item=>[item.id,group] as const)));
const otherCategory={id:'other',zh:'其他爱好',en:'Other interests'};
// Search keywords can be broader than the aliases used to identify saved interests.
const savedAliases:Record<string,string[]>={
 'city-walks':['City walking'],
 films:['Movies'],
 football:['Soccer'],
};
const byAlias=new Map(allHobbies.flatMap(item=>[item.zh,item.en,`${item.zh} ${item.en}`,...savedAliases[item.id]??[]]
 .map(alias=>[normalizeHobby(alias),item] as const)));
export const findHobby=(value:string)=>byAlias.get(normalizeHobby(value));
export function isSelectableHobby(value:string){
 const hobby=findHobby(value);
 return !!hobby&&!retiredHobbyIds.has(hobby.id);
}
export function hobbyLabel(value:string,t:Translate,userId?:string){
 // Seeded city locals store each interest as a Chinese and English pair.
 if(userId?.startsWith('city-local-')){
  const [zh,en,extra]=value.split(' · ');
  if(zh&&en&&extra===undefined)return t(zh,en);
 }
 const hobby=findHobby(value);
 return hobby?t(hobby.zh,hobby.en):value;
}
const categoryForHobby=(hobby?:Hobby)=>(hobby&&categoryByHobbyId.get(hobby.id))??otherCategory;
export const hobbyCategoryId=(value:string)=>categoryForHobby(findHobby(value)).id;

const LEGACY_HOBBY_PHOTO_PREFIX='hobby-photo:';
const CATEGORY_PHOTO_PREFIX='hobby-category-photo:';
const HOBBY_INTRO_PREFIX='hobby-intro:';
export const HOBBY_PHOTO_LIMIT=6;
export const HOBBY_INTRO_LIMIT=180;

function readHobbyRef(ref:string){
 const prefix=[CATEGORY_PHOTO_PREFIX,HOBBY_INTRO_PREFIX,LEGACY_HOBBY_PHOTO_PREFIX].find(value=>ref.startsWith(value));
 if(!prefix)return;
 try{
  const pair:unknown=JSON.parse(ref.slice(prefix.length));
  if(!Array.isArray(pair))return;
  const [key,value]:unknown[]=pair;
  if(typeof key!=='string')return;
  const categoryId=prefix===LEGACY_HOBBY_PHOTO_PREFIX?
   categoryByHobbyId.get(normalizeHobby(key))?.id??hobbyCategoryId(key):key;
  return {categoryId,value,isPhoto:prefix!==HOBBY_INTRO_PREFIX};
 }catch{return;}
}

export function readHobbyDetails(layout?:ProfileLayout|null){
 const photos=new Map<string,string[]>();
 const intros=new Map<string,string>();
 for(const block of layout?.blocks??[]){
  if(block.type!=='skills')continue;
  for(const ref of block.refs??[]){
   const entry=readHobbyRef(ref);
   if(!entry)continue;
   const {categoryId,value,isPhoto}=entry;
   if(!isPhoto){
    if(typeof value==='string'&&value.trim())intros.set(categoryId,value);
    continue;
   }
   const ids=(Array.isArray(value)?value:[value]).filter(
    (id):id is string=>typeof id==='string'&&/^[a-z0-9-]+$/i.test(id)
   );
   if(ids.length)photos.set(categoryId,[...new Set([...(photos.get(categoryId)??[]),...ids])]);
  }
 }
 return {photos,intros};
}

export function updateHobbies(layout:ProfileLayout,photoChanges:ReadonlyMap<string,string[]>,introChanges:ReadonlyMap<string,string>):ProfileLayout{
 const hobbyRefs:string[]=[];
 for(const [categoryId,ids] of photoChanges){
  // A category can have more than six photos from earlier per-interest albums.
  for(let start=0;start<ids.length;start+=HOBBY_PHOTO_LIMIT){
   hobbyRefs.push(CATEGORY_PHOTO_PREFIX+JSON.stringify([categoryId,ids.slice(start,start+HOBBY_PHOTO_LIMIT)]));
  }
 }
 for(const [categoryId,value] of introChanges){
  const intro=value.trim();
  if(intro)hobbyRefs.push(HOBBY_INTRO_PREFIX+JSON.stringify([categoryId,intro]));
 }
 const index=layout.blocks.findIndex(block=>block.type==='skills');
 const blocks=layout.blocks.map((block,i)=>{
  if(block.type!=='skills')return block;
  const refs=(block.refs??[]).filter(ref=>{
   const entry=readHobbyRef(ref);
   return !entry||!(entry.isPhoto?photoChanges:introChanges).has(entry.categoryId);
  });
  if(i===index)refs.push(...hobbyRefs);
  return {...block,refs};
 });
 if(index<0&&hobbyRefs.length){
  const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
  blocks.push({id,type:'skills',span:1,size:'compact',refs:hobbyRefs});
 }
 return {...layout,blocks};
}

export function groupSelectedHobbies(values:string[]){
 const groups=new Map<string,{id:string;zh:string;en:string;items:{value:string;hobby:Hobby|undefined}[]}>();
 const seen=new Set<string>();
 for(const value of values){
  const hobby=findHobby(value),key=hobby?.id||normalizeHobby(value);
  if(!key||seen.has(key))continue;
  seen.add(key);
  const category=categoryForHobby(hobby);
  if(!groups.has(category.id))groups.set(category.id,{id:category.id,zh:category.zh,en:category.en,items:[]});
  groups.get(category.id)!.items.push({value,hobby});
 }
 return [...groups.values()];
}
