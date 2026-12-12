import type { Localized } from '@yotrip/contracts';

// A neighbourhood walk, a food or shopping district, and an outdoor spot.
// City IDs also identify the five commissioned fictional portraits for that city.
type Stops = [Localized, Localized, Localized];
const place = (zh:string,en:string):Localized => ({zh,en});
const settings:Record<string,Stops> = {
 'city-adelaide':[place('北台地大道','North Terrace'),place('阿德莱德中央市场','Adelaide Central Market'),place('阿德莱德植物园','Adelaide Botanic Garden')],
 'city-auckland':[place('德文波特','Devonport'),place('布里托马特街区','Britomart'),place('伊甸山','Mount Eden')],
 'city-bangkok':[place('湄南河畔','the banks of the Chao Phraya'),place('耀华力路','Yaowarat Road'),place('伦披尼公园','Lumphini Park')],
 'city-barcelona':[place('哥特区','the Gothic Quarter'),place('圣安东尼市场','Sant Antoni Market'),place('巴塞罗内塔海边','the Barceloneta waterfront')],
 'city-bath':[place('皇家新月楼','the Royal Crescent'),place('巴斯市政厅市场','Bath Guildhall Market'),place('皇家维多利亚公园','Royal Victoria Park')],
 'city-beijing':[place('什刹海的胡同','the hutongs around Shichahai'),place('护国寺街','Huguosi Street'),place('景山公园','Jingshan Park')],
 'city-berlin':[place('博物馆岛','Museum Island'),place('克罗伊茨贝格','Kreuzberg'),place('蒂尔加滕公园','the Tiergarten')],
 'city-bordeaux':[place('沙特龙区','Chartrons'),place('嘉布遣市场','the Marché des Capucins'),place('加龙河岸','the Garonne riverfront')],
 'city-brisbane':[place('故事桥河段','the river near Story Bridge'),place('西区','West End'),place('南岸公园','South Bank Parklands')],
 'city-bristol':[place('浮港','the Floating Harbour'),place('圣尼古拉斯市场','St Nicholas Market'),place('克利夫顿唐斯草地','the Clifton Downs')],
 'city-busan':[place('甘川文化村','Gamcheon Culture Village'),place('札嘎其市场','Jagalchi Market'),place('海云台海边','Haeundae Beach')],
 'city-cairo':[place('穆伊兹街','Al-Muizz Street'),place('汉哈利利市场','Khan el-Khalili'),place('尼罗河岸','the Nile embankment')],
 'city-cape-town':[place('波卡普','Bo-Kaap'),place('绿市广场','Greenmarket Square'),place('海角区海滨长廊','the Sea Point Promenade')],
 'city-chengdu':[place('玉林街区','the streets of Yulin'),place('建设路','Jianshe Road'),place('人民公园','People’s Park')],
 'city-chiang-mai':[place('古城护城河边','the old city moat'),place('瓦洛洛市场','Warorot Market'),place('素贴山麓','the foothills of Doi Suthep')],
 'city-chicago':[place('芝加哥河畔步道','the Chicago Riverwalk'),place('西环区','the West Loop'),place('密歇根湖岸','the Lake Michigan shore')],
 'city-edinburgh':[place('皇家一英里','the Royal Mile'),place('格拉斯市场广场','the Grassmarket'),place('卡尔顿山','Calton Hill')],
 'city-florence':[place('奥尔特拉诺的工坊街','the workshop streets of Oltrarno'),place('圣安布罗焦市场','Sant’Ambrogio Market'),place('阿尔诺河畔','the banks of the Arno')],
 'city-fukuoka':[place('博多老街','the old streets of Hakata'),place('中洲河边','the Nakasu riverfront'),place('大濠公园','Ōhori Park')],
 'city-granada':[place('阿尔拜辛区','the Albaicín'),place('新广场周边','the streets around Plaza Nueva'),place('圣尼古拉斯观景台','the Mirador de San Nicolás')],
 'city-hangzhou':[place('龙井村','Longjing Village'),place('河坊街','Hefang Street'),place('西湖苏堤','the Su Causeway on West Lake')],
 'city-hong-kong':[place('上环的坡街','the sloping streets of Sheung Wan'),place('九龙城','Kowloon City'),place('尖沙咀海旁','the Tsim Sha Tsui waterfront')],
 'city-hua-hin':[place('华欣老火车站周边','the streets by Hua Hin’s old railway station'),place('华欣夜市','Hua Hin Night Market'),place('筷子山下的海滩','the beach below Khao Takiab')],
 'city-johannesburg':[place('纽敦文化区','the Newtown cultural district'),place('马博嫩街区','the Maboneng neighbourhood'),place('动物园湖','Zoo Lake')],
 'city-krabi':[place('甲米镇河滨步道','Krabi Town’s river walk'),place('镇中心的夜市','the night market in town'),place('甲米河口','the Krabi estuary')],
 'city-kyoto':[place('二年坂和三年坂','Ninenzaka and Sannenzaka'),place('锦市场','Nishiki Market'),place('鸭川河岸','the Kamo riverbank')],
 'city-lisbon':[place('阿尔法玛的石阶','the steps of Alfama'),place('里贝拉市场','Mercado da Ribeira'),place('贝伦河畔','the Belém waterfront')],
 'city-london':[place('南岸步道','the South Bank'),place('博罗市场','Borough Market'),place('摄政公园','Regent’s Park')],
 'city-los-angeles':[place('小东京','Little Tokyo'),place('洛杉矶中央市场','Grand Central Market'),place('格里菲斯公园','Griffith Park')],
 'city-luxor':[place('卢克索神庙附近的老街','the streets around Luxor Temple'),place('卢克索市集','the Luxor souk'),place('尼罗河东岸','the east bank of the Nile')],
 'city-lyon':[place('里昂老城','Vieux Lyon'),place('圣安托万河岸市场','the Saint-Antoine riverside market'),place('金头公园','Parc de la Tête d’Or')],
 'city-madrid':[place('文学区','the Barrio de las Letras'),place('拉瓦皮耶斯','Lavapiés'),place('丽池公园','El Retiro')],
 'city-marseille':[place('潘尼耶街区','Le Panier'),place('老港','the Old Port'),place('法罗宫花园','the gardens of the Palais du Pharo')],
 'city-melbourne':[place('市中心的涂鸦巷','the painted laneways in the city centre'),place('维多利亚女王市场','Queen Victoria Market'),place('雅拉河南岸','the south bank of the Yarra')],
 'city-milan':[place('布雷拉街区','Brera'),place('纳维利运河区','the Navigli'),place('森皮奥内公园','Parco Sempione')],
 'city-montreal':[place('蒙特利尔老城','Old Montréal'),place('迈尔恩德街区','Mile End'),place('皇家山','Mount Royal')],
 'city-munich':[place('玛利亚广场','Marienplatz'),place('谷物市场','the Viktualienmarkt'),place('英式花园','the Englischer Garten')],
 'city-naples':[place('斯帕卡那波利','Spaccanapoli'),place('皮尼亚塞卡市场','the Pignasecca market'),place('蛋堡旁的海岸','the waterfront near Castel dell’Ovo')],
 'city-new-york':[place('布鲁克林大桥步道','the Brooklyn Bridge walkway'),place('下东区','the Lower East Side'),place('高线公园','the High Line')],
 'city-nice':[place('尼斯老城','Old Nice'),place('萨莱亚广场','Cours Saleya'),place('天使湾畔','the shore of the Baie des Anges')],
 'city-osaka':[place('中之岛','Nakanoshima'),place('道顿堀','Dōtonbori'),place('大阪城公园','Osaka Castle Park')],
 'city-oxford':[place('拉德克利夫广场','Radcliffe Square'),place('牛津室内市场','the Covered Market'),place('基督堂草地','Christ Church Meadow')],
 'city-paris':[place('玛黑区的院落','the courtyards of the Marais'),place('阿里格市场','Marché d’Aligre'),place('圣马丁运河','the Canal Saint-Martin')],
 'city-perth':[place('伊丽莎白码头','Elizabeth Quay'),place('北桥街区','Northbridge'),place('国王公园','Kings Park')],
 'city-phuket':[place('普吉老镇','Phuket Old Town'),place('他朗路','Thalang Road'),place('安达曼海岸','the Andaman coast')],
 'city-porto':[place('里贝拉街区','Ribeira'),place('博良市场','Mercado do Bolhão'),place('杜罗河岸','the Douro riverfront')],
 'city-quebec':[place('魁北克老城的城墙','the ramparts of Old Québec'),place('小尚普兰街','Rue du Petit-Champlain'),place('亚伯拉罕平原公园','the Plains of Abraham')],
 'city-queenstown':[place('皇后镇码头','Queenstown Wharf'),place('海滩街','Beach Street'),place('瓦卡蒂普湖畔','the shore of Lake Wakatipu')],
 'city-rio-de-janeiro':[place('圣特雷莎区','Santa Teresa'),place('拉帕街区','Lapa'),place('伊帕内玛海滩','Ipanema Beach')],
 'city-rome':[place('特拉斯提弗列','Trastevere'),place('鲜花广场','Campo de’ Fiori'),place('台伯河边','the Tiber riverbank')],
 'city-san-francisco':[place('北滩街区','North Beach'),place('渡轮大厦','the Ferry Building'),place('金门公园','Golden Gate Park')],
 'city-sao-paulo':[place('保利斯塔大道','Avenida Paulista'),place('自由区','Liberdade'),place('伊比拉普埃拉公园','Ibirapuera Park')],
 'city-sapporo':[place('狸小路','Tanukikōji'),place('二条市场','Nijō Market'),place('大通公园','Ōdōri Park')],
 'city-seattle':[place('先锋广场','Pioneer Square'),place('派克市场','Pike Place Market'),place('煤气厂公园','Gas Works Park')],
 'city-seoul':[place('北村的巷子','the lanes of Bukchon'),place('广藏市场','Gwangjang Market'),place('清溪川步道','the Cheonggyecheon stream walk')],
 'city-seville':[place('圣十字区','Santa Cruz'),place('特里亚纳市场','Mercado de Triana'),place('玛丽亚路易莎公园','Parque de María Luisa')],
 'city-shanghai':[place('苏州河边的里弄','the lanes by Suzhou Creek'),place('愚园路','Yuyuan Road'),place('徐汇滨江','the Xuhui riverfront')],
 'city-singapore':[place('如切街区','Joo Chiat'),place('牛车水熟食中心','Chinatown Complex Food Centre'),place('新加坡植物园','the Singapore Botanic Gardens')],
 'city-sydney':[place('岩石区','The Rocks'),place('禧市','Haymarket'),place('悉尼皇家植物园','the Royal Botanic Garden Sydney')],
 'city-tokyo':[place('谷中的巷子','the lanes of Yanaka'),place('筑地场外市场','Tsukiji Outer Market'),place('上野公园','Ueno Park')],
 'city-toronto':[place('酿酒厂区','the Distillery District'),place('圣劳伦斯市场','St Lawrence Market'),place('海滨步道','the waterfront trail')],
 'city-valencia':[place('卡门街区','El Carmen'),place('瓦伦西亚中央市场','Valencia’s Mercado Central'),place('图里亚花园','the Turia Gardens')],
 'city-vancouver':[place('盖士镇','Gastown'),place('格兰维尔岛市场','Granville Island Public Market'),place('斯坦利公园海堤','the Stanley Park seawall')],
 'city-venice':[place('卡纳雷吉欧区','Cannaregio'),place('里亚尔托市场','Rialto Market'),place('扎特雷河岸','the Zattere waterfront')],
 'city-victoria':[place('维多利亚内港','Victoria’s Inner Harbour'),place('菲斯加德街','Fisgard Street'),place('比肯山公园','Beacon Hill Park')],
 'city-xian':[place('城墙永宁门一带','the city wall around Yongning Gate'),place('洒金桥','Sajinqiao'),place('环城公园','the park around the city wall')],
};

export function localSetting(cityId:string,index:number){
 const stops=settings[cityId];
 if(!stops)return null;
 const [walk,market,park]=stops;
 switch(index){
  case 0:return place(`我常在${walk.zh}散步，口袋里总带着一本画门窗的小册子。`,`I walk around ${walk.en} with a pocket notebook for sketching doors and windows.`);
  case 1:return place(`想找吃的，我一般从${market.zh}逛起。我喜欢尝一小份，再和朋友分着吃下一样。`,`My food walks start around ${market.en}. I like to share small bites with a friend so we can try one more thing.`);
  case 2:return place(`我喜欢拍${walk.zh}的街景。隔几个小时回到同一个路口，光线就能把画面变个样。`,`I photograph the streets around ${walk.en}. A few hours can change the light enough to make the same corner feel new.`);
  case 3:return place(`我逛旧书店时专找写${walk.zh}的书。读到喜欢的一段，就带着书去街上对照着看。`,`In second-hand bookshops I look for stories about ${walk.en}. When a passage catches my eye, I take the book out on a walk.`);
  case 4:return place(`我的速写本里画得最多的是${park.zh}。有时一页只画树影，有时全是散步的人。`,`Most pages in my sketchbook are studies of ${park.en}. Some are all shadows; others are filled with people out for a walk.`);
  default:throw new RangeError('Unknown city local persona');
 }
}

export function localProfileLanguage(city:{id:string;country:string}):'zh'|'en' {
 return city.country==='China'&&!['city-hong-kong','city-macao'].includes(city.id)?'zh':'en';
}

export function cityLocalSignature(city:{id:string;country:string;name:Localized},index:number):string {
 const [walk,market,park]=settings[city.id]??[city.name,city.name,city.name];
 const signatures=[
  place(`把${walk.zh}的门窗画进口袋本。`,`A pocket sketchbook for the doorways of ${walk.en}.`),
  place(`我的美食地图从${market.zh}开始。`,`My food map starts at ${market.en}.`),
  place(`在${walk.zh}等一道好光。`,`Waiting for the right light around ${walk.en}.`),
  place(`带一本书去${walk.zh}散步。`,`Taking a book for a walk around ${walk.en}.`),
  place(`把${park.zh}的树影留在速写本里。`,`Sketching trees and passing shadows at ${park.en}.`),
 ];
 const signature=signatures[index];
 return signature[localProfileLanguage(city)];
}
