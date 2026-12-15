import { createPriceSimulator, createQuoteBuilder, renderComparison, euro } from './quote-ui.js';
import { normalizeQuote, calculateQuote } from './quote-core.js';
import { exampleComparison } from './quote-examples.js';
const root=document.querySelector('#pricing-content'), tools=[...document.querySelectorAll('[data-tool]')];
const simulator=createPriceSimulator(), builder=createQuoteBuilder();
function select(key) {
  for(const b of tools) b.setAttribute('aria-selected',String(b.dataset.tool===key));
  if(key==='simulator') root.replaceChildren(simulator);
  else if(key==='compare') {
    const data=exampleComparison();
    const result=document.createElement('p');result.setAttribute('role','status');
    root.replaceChildren(renderComparison(data,s=>{result.textContent='Simulation · formule choisie à '+euro(s.total)+'. Aucun paiement effectué.';}),result);
  } else {
    const button=document.createElement('button');button.type='button';button.className='button small';button.textContent='Afficher le récapitulatif';
    const out=document.createElement('pre');out.className='quote-summary';out.setAttribute('role','status');
    button.addEventListener('click',()=>{
      try {
        let n=0;const options=normalizeQuote(builder.read(),()=>String(++n));
        out.textContent=options.map(o=>{
          const base=calculateQuote(o),full=calculateQuote(o,o.lines.filter(l=>l.optional).map(l=>l.id));
          return o.label+' · '+o.days+' jour(s)\n'+o.lines.map(l=>l.label+' · '+(l.quantityMilli/1000)+' × '+euro(l.unitCents)+(l.optional?' · option':'')).join('\n')+
            '\nTotal inclus : '+euro(base.total)+' · avec toutes les options : '+euro(full.total);
        }).join('\n\n');
      } catch(e) {out.textContent=e.message;}
    });
    root.replaceChildren(builder.element,button,out);
  }
}
tools.forEach(b=>b.addEventListener('click',()=>select(b.dataset.tool)));select(location.hash==='#compare'?'compare':'simulator');
