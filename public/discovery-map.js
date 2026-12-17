import { cityPoint, cityMapLink } from './discovery-core.js';

export function renderCityMap(root,providers) {
  const ns='http://www.w3.org/2000/svg';
  const make=(tag,text='')=>{const el=document.createElement(tag);el.textContent=text;return el;};
  const points=providers.map(p=>({p,point:cityPoint(p.city)})).filter(x=>x.point);
  root.replaceChildren();
  if(!points.length) {root.append(make('p','Aucune ville cartographiée dans ces résultats.'));return;}
  const svg=document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 480 380');svg.setAttribute('role','img');
  svg.setAttribute('aria-label','Carte indicative des centres des villes des résultats');
  // Schematic outline of metropolitan France, in longitude and latitude.
  const outline=[[-4.8,48.5],[-3,48.9],[-1.6,48.6],[-1.9,49.7],[0,49.5],[1.6,50.1],[2.5,51],[4.2,50],[6.2,49.5],[8.2,48.9],[7.6,47.6],[6.1,46.5],[7.5,44.1],[7.4,43.7],[5.3,43.3],[3,42.5],[0.2,42.7],[-1.8,43.4],[-1.2,45.5],[-2,47.3],[-4.8,48.5]];
  const project=([lat,lon])=>[30+(lon+5)*32, 25+(51.5-lat)*38];
  const polygon=document.createElementNS(ns,'polygon');
  polygon.setAttribute('points',outline.map(([lon,lat])=>project([lat,lon]).join(',')).join(' '));
  polygon.setAttribute('fill','#e7eee9');polygon.setAttribute('stroke','#9eafa5');svg.append(polygon);
  const cities=new Map();
  for(const item of points) {
    const key=item.p.city; if(!cities.has(key))cities.set(key,[]);cities.get(key).push(item);
  }
  const list=make('div');list.className='map-cities';
  for(const [city,items] of cities) {
    const [x,y]=project(items[0].point), dot=document.createElementNS(ns,'circle');
    dot.setAttribute('cx',x);dot.setAttribute('cy',y);dot.setAttribute('r',Math.min(10,4+items.length));
    dot.setAttribute('fill','#206747');dot.setAttribute('stroke','white');dot.setAttribute('stroke-width','2');
    const title=document.createElementNS(ns,'title');title.textContent=city;dot.append(title);svg.append(dot);
    const link=make('a',city+' · '+items.length+' profil(s)');link.href=cityMapLink(city);
    link.target='_blank';link.rel='noopener noreferrer';list.append(link);
  }
  root.append(svg,make('p','Positions approximatives des centres-villes. Les liens ouvrent OpenStreetMap.'),list);
  if(points.length<providers.length)root.append(make('p','Certaines villes ne sont pas encore cartographiées.'));
}
