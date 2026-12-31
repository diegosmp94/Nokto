export const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const aliases = [
  ['Plomberie','fuite robinet lavabo toilette wc chauffe eau debouchage'],
  ['Électricité','prise tableau disjoncteur luminaire electricien'],
  ['Menuiserie','bois porte fenetre parquet menuisier'],
  ['Peinture','peintre mur plafond enduit'],
  ['Maçonnerie','macon beton mur facade'],
  ['Rénovation','travaux renovation appartement maison'],
  ['Ménage','nettoyage entretien propreté'],
  ['Jardinage','jardin tonte haie jardinier'],
  ['Déménagement','demenageur transport cartons'],
  ['Informatique','ordinateur pc wifi reseau depannage'],
  ['Climatisation et chauffage','clim radiateur chaudiere pompe chaleur'],
  ['Carrelage','carreleur faience sol'],
  ['Montage de meubles','armoire meuble ikea assemblage'],
  ['Installation de cuisine','cuisine placard plan travail meubles cuisine']
];
export function searchTerms(value) {
  const base=normalize(value);
  return base+' '+aliases.filter(([name])=>base.includes(normalize(name))).map(([,terms])=>normalize(terms)).join(' ');
}
export function matchesSearch(haystack,query) {
  const words=normalize(query).split(/\s+/).filter(Boolean).slice(0,8);
  const target=searchTerms(haystack);
  return words.every(w=>target.includes(w));
}
export function relevanceScore(value,query) {
  const target=normalize(value), words=normalize(query).split(/\s+/).filter(Boolean).slice(0,8);
  return words.reduce((score,word)=>score+(target.includes(word)?2:searchTerms(target).includes(word)?1:0),0);
}
// Approximate city centres, never street addresses. Unlisted cities remain unmapped.
const centres = {
  Paris:[48.8566,2.3522],Créteil:[48.7904,2.4556],'Vitry-sur-Seine':[48.7877,2.3925],
  'Ivry-sur-Seine':[48.8152,2.3871],'Champigny-sur-Marne':[48.8167,2.5167],
  'Chevilly-Larue':[48.7672,2.3444],'Boissy-Saint-Léger':[48.7556,2.5064],
  Lyon:[45.764,4.8357],Marseille:[43.2965,5.3698],Lille:[50.6292,3.0573],
  Toulouse:[43.6047,1.4442],Bordeaux:[44.8378,-0.5792],Nantes:[47.2184,-1.5536],
  Strasbourg:[48.5734,7.7521],Montpellier:[43.6108,3.8767],Nice:[43.7102,7.262],
  Rennes:[48.1173,-1.6778],Rouen:[49.4431,1.0993],Grenoble:[45.1885,5.7245]
};
const lookup=new Map(Object.entries(centres).map(([name,point])=>[normalize(name),point]));
export function cityPoint(city) { return lookup.get(cityKey(city)) ?? lookup.get(normalize(city)) ?? null; }
export function cityMapLink(city) {
  const point=cityPoint(city);
  return point ? 'https://www.openstreetmap.org/?mlat='+point[0]+'&mlon='+point[1]+'#map=12/'+point[0]+'/'+point[1] : null;
}

let loading;
const cityKey = value => normalize(value).replace(/[-’'()]/g,' ').replace(/\s+/g,' ').trim();
export function indexCities(rows) {
  const ambiguous = new Set(), byName = new Map();
  for (const [name, dept, lat, lon] of rows) {
    const key = cityKey(name);
    if (byName.has(key)) ambiguous.add(key);
    byName.set(key,[lat,lon]);
    lookup.set(key+' '+dept.toLowerCase(),[lat,lon]);
  }
  for(const [key,point] of byName)lookup.set(key,ambiguous.has(key)?null:point);
}
export async function loadCities() {
  loading ??= fetch('/communes.json').then(res=>res.json()).then(indexCities).catch(()=>{
    loading=null;
    throw new Error('Les distances sont indisponibles. Réessayez sans rayon.');
  });
  return loading;
}
export function distanceKm(a,b) {
  const rad=Math.PI/180;
  const h=Math.sin((b[0]-a[0])*rad/2)**2 + Math.cos(a[0]*rad)*Math.cos(b[0]*rad)*Math.sin((b[1]-a[1])*rad/2)**2;
  return 12742*Math.asin(Math.sqrt(Math.min(1,h)));
}
