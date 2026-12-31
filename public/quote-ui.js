import { calculateQuote, normalizeQuote, parseDecimal } from './quote-core.js';

export const euro = n => new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(n/100);
const el=(tag,text='',cls='')=>{ const n=document.createElement(tag); if (text!=='') n.textContent=String(text); if(cls)n.className=cls; return n; };
const unitLabel=()=>'prestation';
const lineText=line=>line.label+' · '+(line.quantityMilli/1000).toLocaleString('fr-FR')+' '+unitLabel(line.billingUnit)+(line.quantityMilli>1000?'s':'')+' × '+euro(line.unitCents);
const btn=(text,fn,cls='button secondary small')=>{const b=el('button',text,cls);b.type='button';b.addEventListener('click',fn);return b;};
function field(label,value='',placeholder='',kind='decimal') {
  const wrap=el('label','','field'), input=el('input'); input.type='text'; input.value=value;
  if (kind==='decimal') input.inputMode='decimal';
  input.placeholder=placeholder; wrap.append(el('span',label),input); return {wrap,input};
}
function number(input,digits=2) {
  const n=parseDecimal(input.value,digits);
  if(n===null) throw new Error('Renseignez les montants et quantités avec des nombres valides.');
  return n;
}
export function createQuoteBuilder() {
  const root=el('div','','quote-builder'), list=el('div','','quote-formulas'), output=el('output','','quote-total');
  const error=el('p','','quote-error'); error.setAttribute('role','status');
  const formulas=[];
  function update() {
    for (const f of formulas) {
      try {
        let n=0; const option=normalizeQuote([readFormula(f)],()=>String(++n))[0];
        const base=calculateQuote(option), full=calculateQuote(option,option.lines.filter(l=>l.optional).map(l=>l.id));
        f.preview.textContent='Total · '+euro(base.total)+(full.total!==base.total?' à '+euro(full.total)+' avec options':'');
      } catch { f.preview.textContent='Formule à compléter'; }
    }
    try {
      const raw=read(), normalized=normalizeQuote(raw,()=>String(++serial));
      const first=calculateQuote(normalized[0]), full=calculateQuote(normalized[0],normalized[0].lines.filter(l=>l.optional).map(l=>l.id));
      output.textContent='Première formule · ' + euro(first.total) + (full.total!==first.total?' à '+euro(full.total)+' avec options':'');
      error.textContent='';
    } catch(e) { output.textContent='Total à compléter'; error.textContent=e.message; }
  }
  let serial=0;
  function addLine(formula,initial={}) {
    const row=el('div','','quote-line'), desc=field('Désignation',initial.label || '','Ex. Main-d’œuvre','text'),
      qty=field('Nombre de prestations','1'), unit=field('Prix par unité avant taxe','','Ex. 80,00');
    const billing=el('select'), billingWrap=el('label','','field');
    for (const [value,label] of [['prestation','À la prestation']]) {
      const o=el('option',label); o.value=value; billing.append(o);
    }
    billing.value='prestation';
    billingWrap.append(el('span','Mode de tarification'),billing);
    const optional=el('input'); optional.type='checkbox';
    const check=el('label','','quote-check'); check.append(optional,document.createTextNode('Option facultative'));
    const line={row,desc,qty,unit,billing,optional}; formula.lines.push(line);
    const remove=btn('Retirer',()=>{ if(formula.lines.length===1)return; formula.lines.splice(formula.lines.indexOf(line),1);row.remove();update(); });
    row.append(desc.wrap,billingWrap,qty.wrap,unit.wrap,check,remove); formula.lineList.append(row);
  }
  function addFormula() {
    if(formulas.length>=5)return;
    const panel=el('fieldset','','quote-formula'), title=el('legend','Formule '+(formulas.length+1));
    const name=field('Nom de la formule',formulas.length?'':'Standard','Ex. Essentielle','text'),
      days=field('Délai en jours','1'), discount=field('Remise (%)','0'), tax=field('TVA (%) si applicable','0'),
      note=field('Périmètre et conditions','','Ex. Fourniture incluse','text');
    const lineList=el('div','','quote-lines'), preview=el('output','','quote-total'), formula={panel,title,name,days,discount,tax,note,lineList,preview,lines:[]};
    formulas.push(formula);
    const grid=el('div','','quote-fields'); grid.append(name.wrap,days.wrap,discount.wrap,tax.wrap,note.wrap);
    panel.append(title,grid,lineList,preview,btn('Ajouter une ligne ou option',()=>{if(formula.lines.length<20){addLine(formula);update();}}),
      btn('Retirer la formule',()=>{if(formulas.length===1)return;formulas.splice(formulas.indexOf(formula),1);panel.remove();
        formulas.forEach((f,i)=>{f.title.textContent='Formule '+(i+1);});update();}));
    list.append(panel); addLine(formula); update();
  }
  function readFormula(f) {
    return {label:f.name.input.value,note:f.note.input.value,days:number(f.days.input,0),
      discountBps:number(f.discount.input),taxBps:number(f.tax.input),
      lines:f.lines.map(l=>({label:l.desc.input.value,quantityMilli:number(l.qty.input,3),
        unitCents:number(l.unit.input),billingUnit:l.billing.value,optional:l.optional.checked}))};
  }
  function read() { return formulas.map(readFormula); }
  function applyEstimate({sale,discount,tax}) {
    const f=formulas[0], line=f.lines[0];
    line.desc.input.value ||= 'Intervention'; line.qty.input.value='1'; line.unit.input.value=(sale/100).toFixed(2);
    line.billing.value='prestation'; line.optional.checked=false; f.discount.input.value=String(discount/100); f.tax.input.value=String(tax/100); update();
  }
  root.append(el('p','Le prix est fixé à la prestation. Précisez le périmètre et les options dans chaque formule.','fine'),list,
    btn('Ajouter une formule',()=>{addFormula();update();}),output,error);
  root.addEventListener('input',update); root.addEventListener('change',update);
  addFormula();
  return {element:root,read,applyEstimate};
}
export function renderComparison(data,onChoose) {
  const root=el('div','','quote-comparison'), controls=el('div','','quote-fields'), sort=el('select');
  const sortLabel=el('label','','field'); sortLabel.append(el('span','Trier par'));
  for(const [v,t] of [['price','Prix total'],['days','Délai'],['rating','Note du prestataire']]) {
    const o=el('option',t);o.value=v;sort.append(o);
  }
  sortLabel.append(sort);
  const budget=field('Budget maximal (€)',data.job.budgetMax ? String(data.job.budgetMax/100) : '','Facultatif');
  const only=el('input');only.type='checkbox';
  const filter=el('label','','quote-check');filter.append(only,document.createTextNode('Afficher uniquement dans le budget'));
  controls.append(sortLabel,budget.wrap,filter);
  const list=el('div','','quote-offers'), states=[];
  const message=el('p','','quote-error');message.setAttribute('role','status');
  function limit() {
    if(!budget.input.value.trim())return null;
    const n=parseDecimal(budget.input.value);return n===null?NaN:n;
  }
  function reorder() {
    const cap=limit();message.textContent=Number.isNaN(cap)?'Budget invalide.':'';
    const sorted=[...states].sort((a,b)=>sort.value==='days' ? (a.option.days ?? 999)-(b.option.days ?? 999) :
      sort.value==='rating' ? (b.offer.rating ?? -1)-(a.offer.rating ?? -1) : a.total-b.total);
    for(const s of sorted) { s.card.hidden=only.checked && cap!==null && Number.isFinite(cap) && s.total>cap; list.append(s.card); }
  }
  for(const offer of data.offers) {
    const card=el('article','','quote-offer'), select=el('select'), label=el('label','','field');
    label.append(el('span','Formule'),select);
    for(const option of offer.formulas) { const o=el('option',option.label);o.value=option.id;select.append(o); }
    const detail=el('div','','quote-details'), extras=el('div','','quote-extras'), total=el('output','','quote-total'),
      budgetNote=el('p','','fine');
    const s={card,offer,option:offer.formulas[0],total:0,extras:[]}; states.push(s);
    function updateTotal() {
      const result=calculateQuote(s.option,s.extras);s.total=result.total;
      total.textContent='Total du devis · '+euro(result.total);
      detail.replaceChildren(el('p',s.option.note || 'Périmètre à confirmer','fine'),
        el('p',s.option.days===null?'Délai à confirmer':'Délai annoncé · '+s.option.days+' jour(s)','fine'));
      const lines=el('ul','','quote-breakdown');
      for(const l of result.lines) lines.append(el('li',lineText(l)+' = '+euro(l.total)));
      detail.append(lines,el('p','Sous-total '+euro(result.subtotal)+' · Remise '+euro(result.discount)+' · TVA '+euro(result.tax),'fine'),
        el('p','Aucun paiement ni frais de plateforme sur le site.','fine'));
      const cap=limit();
      budgetNote.textContent=cap===null || !Number.isFinite(cap)?'':result.total<=cap?'Dans votre budget':'Dépassement · '+euro(result.total-cap);
    }
    function renderOptions() {
      s.option=offer.formulas.find(o=>o.id===select.value);s.extras=[];extras.replaceChildren();
      for(const line of s.option.lines.filter(l=>l.optional)) {
        const input=el('input');input.type='checkbox';const l=el('label','','quote-check');
        l.append(input,document.createTextNode(line.label+' · '+euro(Math.round(line.quantityMilli*line.unitCents/1000))+' avant taxe et remise'));
        input.addEventListener('change',()=>{s.extras=[...extras.querySelectorAll('input:checked')].map(i=>i.value);updateTotal();reorder();});
        input.value=line.id;extras.append(l);
      }
      updateTotal();
    }
    select.addEventListener('change',()=>{renderOptions();reorder();});
    card.append(el('h3',offer.name),el('p',offer.reviewCount?'★ '+Number(offer.rating).toFixed(1)+' / 5 · '+offer.reviewCount+' avis':'Aucun avis visible','fine'),
      el('p',offer.message,'preserve'),label,extras,detail,total,budgetNote);
    if(typeof onChoose==='function') card.append(btn('Accepter cette formule',()=>onChoose({offerId:offer.id,optionId:s.option.id,extras:[...s.extras],total:s.total}),'button small'));
    renderOptions();list.append(card);
    s.update=updateTotal;
  }
  sort.addEventListener('change',reorder);only.addEventListener('change',reorder);
  budget.input.addEventListener('input',()=>{states.forEach(s=>s.update());reorder();});
  root.append(el('p','Comparez le périmètre, le délai et le prix annoncé par chaque prestataire.','fine'),
    controls,message,list);
  if(!states.length)list.append(el('p','Aucun devis reçu pour cette demande.'));
  reorder();return root;
}
export function renderQuoteDetail(data) {
  const root=el('div','','quote-builder'), select=el('select'), label=el('label','','field'), body=el('div','','quote-details');
  label.append(el('span','Formule'),select);
  for (const f of data.formulas) { const o=el('option',f.label);o.value=f.id;select.append(o); }
  if(data.selected) select.value=data.selected.optionId;
  function update() {
    const option=data.formulas.find(f=>f.id===select.value), chosen=data.selected?.optionId===option.id;
    const result=calculateQuote(option,chosen?data.selected.extras:[]);
    const lines=el('ul','','quote-breakdown');
    for (const line of result.lines) lines.append(el('li',lineText(line)+' = '+euro(line.total)));
    body.replaceChildren(el('p',chosen?'Formule retenue':'Aperçu de la formule','fine'),
      el('p',option.note || 'Périmètre à confirmer','fine'),
      el('p',option.days===null?'Délai à confirmer':option.days+' jour(s)','fine'),lines,
      el('p','Remise · '+euro(result.discount)+' · TVA · '+euro(result.tax),'fine'),
      el('p','Aucun paiement ni frais de plateforme sur le site.','fine'),
      el('output','Total · '+euro(result.total),'quote-total'));
    if(!chosen) for(const line of option.lines.filter(l=>l.optional)) body.append(el('p','Option disponible · '+line.label+' · '+euro(Math.round(line.quantityMilli*line.unitCents/1000))+' avant taxe et remise','fine'));
  }
  select.addEventListener('change',update);root.append(el('p',data.message,'preserve'),label,body);update();return root;
}
export function createPriceSimulator(onApply=null) {
  const root=el('div','','quote-builder'), grid=el('div','','quote-fields'), out=el('div','','quote-total');
  const fields={labor:field('Coût interne estimé de la prestation (€)','0'),
    material:field('Coût des fournitures (€)','0'),travel:field('Déplacement et autres coûts (€)','0'),
    markup:field('Majoration sur coûts (%)','20'),discount:field('Remise commerciale (%)','0'),tax:field('TVA (%) si applicable','0')};
  for(const f of Object.values(fields)) grid.append(f.wrap);
  let estimate=null;
  const apply=onApply ? btn('Reporter sur la première ligne et ses taux',()=>{if(estimate)onApply(estimate);}) : null;
  function update() {
    try {
      const cost=number(fields.labor.input)+number(fields.material.input)+number(fields.travel.input);
      const markup=number(fields.markup.input), discount=number(fields.discount.input), tax=number(fields.tax.input);
      if(markup>100000 || discount>10000 || tax>10000) throw new Error('Pourcentage hors limites.');
      const sale=Math.round(cost*(10000+markup)/10000);
      if (!cost) {
        estimate=null;
        if(apply)apply.disabled=true;
        out.replaceChildren(el('p','Indiquez vos coûts pour obtenir une estimation.'));
        return;
      }
      const r=calculateQuote({lines:[{id:'base',label:'Prestation',quantityMilli:1000,unitCents:sale,optional:false}],discountBps:discount,taxBps:tax});
      estimate={sale,discount,tax}; if(apply) apply.disabled=false;
      out.replaceChildren(el('strong','Total estimé · '+euro(r.total)),el('p','Coûts internes · '+euro(cost)),
        el('p','Prix avant remise · '+euro(sale)+' · Remise · '+euro(r.discount)),
        el('p','TVA · '+euro(r.tax)),
        el('p','Commission prévue si intervention réalisée (20 %) · '+euro(r.fee)),
        el('p','Part prestataire avant charges · '+euro(r.total-r.fee)),
        el('p','Reste estimé après commission, TVA et coûts · '+euro(r.total-r.fee-r.tax-cost)));
    } catch(e) { estimate=null; if(apply)apply.disabled=true; out.replaceChildren(el('p',e.message)); }
  }
  root.append(el('p','Simulation locale. Les coûts internes et la majoration restent dans ce navigateur.','fine'),grid,out);
  if(apply)root.append(apply);
  if(apply)apply.disabled=true;
  out.setAttribute('role','status');
  out.textContent='Saisissez vos coûts pour obtenir une estimation.';
  root.addEventListener('input',update);return root;
}
