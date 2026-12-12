import {placeText, type TranslationLocale} from '@yotrip/contracts';
import records from './demo-bios.json' with {type:'json'};

// Only exact, published demo copy is eligible. Never translate user-written bios here.
const templates={
 es:[
  'Paseo por {0} con una libreta de bolsillo para dibujar puertas y ventanas.',
  'Mis rutas gastronómicas empiezan por {0}. Me gusta compartir pequeños bocados para probar más cosas.',
  'Fotografío las calles cerca de {0}. Unas horas bastan para que la luz cambie por completo una esquina.',
  'Busco historias sobre {0} en librerías de segunda mano. Si me gusta un pasaje, salgo a pasear con el libro.',
  'Casi todo mi cuaderno son dibujos de {0}. A veces solo dibujo sombras, otras veces a los paseantes.',
  'Elijo un barrio y dibujo las entradas que encuentro por el camino.',
  'En el mercado miro lo que compra la gente antes de decidir qué cocinar.',
  'Me detengo dos veces en la misma esquina, primero para mirar los edificios y luego las sombras.',
  'Me gusta conocer la ciudad a través de los libros locales. A veces un pequeño mapa basta para pasar la tarde.',
  'Llevo un lápiz y busco un banco tranquilo para dibujar árboles y transeúntes.',
 ],
 fr:[
  'Je me promène près de {0} avec un carnet de poche pour dessiner les portes et les fenêtres.',
  'Mes balades gourmandes commencent près de {0}. Je partage de petites bouchées pour découvrir plus de saveurs.',
  'Je photographie les rues près de {0}. En quelques heures, la lumière transforme un même coin de rue.',
  'Chez les bouquinistes, je cherche des récits sur {0}. Quand un passage me plaît, je pars me promener avec le livre.',
  'Mon carnet est rempli de croquis de {0}. Certaines pages ne montrent que des ombres, d’autres des promeneurs.',
  'Je choisis un quartier et je dessine les entrées que je découvre en chemin.',
  'Au marché, je regarde ce que les gens achètent avant de décider du dîner.',
  'Je m’arrête deux fois au même carrefour, pour les bâtiments puis pour les ombres.',
  'Je découvre la ville au rayon local des librairies. Une petite carte suffit parfois pour tout un après-midi.',
  'Je cherche un banc tranquille pour dessiner les arbres et les passants au crayon.',
 ],
 de:[
  'Rund um {0} zeichne ich Türen und Fenster in mein kleines Skizzenbuch.',
  'Meine kulinarischen Spaziergänge beginnen bei {0}. Ich teile gern kleine Portionen, um mehr probieren zu können.',
  'Ich fotografiere die Straßen rund um {0}. Nach wenigen Stunden sieht dieselbe Ecke im neuen Licht ganz anders aus.',
  'In Antiquariaten suche ich Geschichten über {0}. Gefällt mir eine Stelle, nehme ich das Buch mit auf einen Spaziergang.',
  'In meinem Skizzenbuch sieht man oft {0}. Manche Seiten zeigen nur Schatten, andere die Spaziergänger.',
  'Ich suche mir ein Viertel aus und zeichne die Hauseingänge, die mir unterwegs auffallen.',
  'Auf dem Markt schaue ich erst, was die Leute einkaufen, bevor ich das Abendessen plane.',
  'Ich halte zweimal an derselben Ecke an, erst für die Gebäude und dann für die Schatten.',
  'Am liebsten entdecke ich Städte in der regionalen Abteilung einer Buchhandlung. Eine kleine Karte reicht manchmal für den ganzen Nachmittag.',
  'Ich suche mir eine ruhige Bank und zeichne mit dem Bleistift Bäume und Passanten.',
 ],
};

export function translatedDemoBio(source:string,language:Exclude<TranslationLocale,'zh'|'en'>){
 if(!Object.hasOwn(records,source))return;
 const [en,zh,body,spot,index]=records[source as keyof typeof records] as [string,string,string,string,number];
 if(language==='zh-TW')return '我的城市是'+zh+'。'+body;
 const city=placeText({zh,en},language);
 const intro={es:'Vivo en ',fr:'J’habite à ',de:'Ich wohne in '}[language];
 return intro+city+'. '+templates[language][index+(spot?0:5)].replace('{0}',spot);
}
