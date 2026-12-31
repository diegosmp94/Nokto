const el=(tag,text='',cls='')=>{const n=document.createElement(tag);if(text!=='')n.textContent=String(text);if(cls)n.className=cls;return n;};
const button=(text,fn,primary=false)=>{const b=el('button',text,primary?'ws-primary':'ws-outline');b.type='button';b.addEventListener('click',fn);return b;};
const money=n=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format((n || 0)/100);
const when=s=>new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',dateStyle:'medium',timeStyle:'short'}).format(new Date(s));
const labels={advance:'Facture d’acompte',final:'Facture de solde',credit:'Avoir',receipt:'Reçu',
  open:'À examiner',rejected:'Refusé',refunding:'Remboursement à vérifier',refund_pending:'Remboursement en cours',
  refunded:'Remboursé',completed:'Terminé',refund_failed:'Remboursement en échec',booked:'Réservé',cancelled:'Annulé',commission:'Facture de commission','commission-credit':'Avoir sur commission'};
function field(form,label,type='text',value='',opts={}) {
  const wrap=el('label',label), input=el(type==='textarea'?'textarea':type==='select'?'select':'input');
  if(!['textarea','select'].includes(type))input.type=type;
  for(const [k,v] of Object.entries(opts)) {
    if(k==='choices')for(const [id,name] of v){const o=el('option',name);o.value=id;input.append(o);}
    else if(k==='required')input.required=v;
    else if(k==='checked')input.checked=v;
    else input.setAttribute(k,String(v));
  }
  if(type!=='checkbox') input.value=value;
  wrap.append(input);form.append(wrap);return input;
}
function formAction(form,label,fn) {
  const b=el('button',label,'ws-primary');b.type='submit';const error=el('p','','ws-error');error.setAttribute('role','status');
  form.append(b,error);
  form.addEventListener('submit',async e=>{e.preventDefault();b.disabled=true;error.textContent='';
    try{await fn();}catch(err){error.textContent=err.message;}finally{b.disabled=false;}});
}
function panel(title,description='') {
  const p=el('section','','ws-panel ws-operation-panel');p.append(el('h2',title));
  if(description)p.append(el('p',description,'ws-muted'));return p;
}
function row(title,detail,actions=[]) {
  const r=el('article','','ws-operation-row'), copy=el('div');copy.append(el('strong',title),el('p',detail,'ws-muted'));
  r.append(copy);if(actions.length){const a=el('div','','ws-actions');a.append(...actions);r.append(a);}return r;
}
function parisParts(date) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',
    day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
}
function parisInstant(value) {
  if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value))throw new Error('Date invalide.');
  const nominal=Date.parse(value+'Z'), candidates=[60,120].map(offset=>new Date(nominal-offset*60000)).filter(d=>{
    const p=parisParts(d);return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute===value;
  });
  if(candidates.length!==1)throw new Error('Cette heure est ambiguë ou inexistante à Paris. Choisissez une autre heure.');
  return candidates[0].toISOString();
}
export async function renderOperations({page,role,root,api,member,dialog,refresh,demo=false}) {
  const host=el('div','','ws-operations');root.append(host);
  const close=()=>document.querySelector('#ws-dialog').close();
  const reload=async()=>{await refresh();close();host.replaceChildren();await fill();};
  const guarded=fn=>async()=>{try{await fn();}catch(e){dialog('Action indisponible',el('p',e.message,'ws-error'));}};
  async function booking(job) {
    const wrap=el('div'), content=el('div'), duration=el('select');
    for(const n of [15,30,60,90,120,180,240,360,480,720]){const o=el('option',n+' min');o.value=String(n);duration.append(o);}
    duration.value='60';const label=el('label','Durée');label.append(duration);wrap.append(label,content);
    async function update() {
      content.replaceChildren(el('p','Chargement des créneaux…'));
      const r=await api('/jobs/'+job.id+'/booking?duration='+duration.value);content.replaceChildren();
      if(r.booking) {
        content.append(el('p',when(r.booking.startsAt)+' – '+when(r.booking.endsAt)+' · Europe/Paris'));
        if(r.canCancel)content.append(button('Annuler le créneau',guarded(async()=>{
          await api('/jobs/'+job.id+'/booking/cancel','POST',{});await reload();
        })));
      } else if(!r.canBook)content.append(el('p','Aucun créneau réservé. Le demandeur peut réserver après paiement.'));
      else if(!r.options.length)content.append(el('p','Aucun créneau libre pour cette durée.'));
      else {
        const form=el('form'), select=field(form,'Créneau disponible à Paris','select','','');
        for(const v of r.options){const o=el('option',when(v.startsAt)+' – '+when(v.endsAt));o.value=v.slotId+'|'+v.startsAt;select.append(o);}
        formAction(form,'Réserver ce créneau',async()=>{
          const [slotId,startsAt]=select.value.split('|');
          await api('/jobs/'+job.id+'/booking','POST',{slotId,startsAt,durationMinutes:Number(duration.value)});await reload();
        });content.append(form);
      }
    }
    duration.addEventListener('change',()=>void update().catch(e=>content.replaceChildren(el('p',e.message,'ws-error'))));
    dialog('Créneau · '+job.title,wrap);await update();
  }
  async function dispute(job) {
    const {dispute:d}=await api('/jobs/'+job.id+'/dispute');
    if(d){dialog('Litige · '+job.title,el('p',labels[d.status] || d.status),el('p',d.reason),
      ...(d.decision?[el('p','Décision · '+d.decision)]:[]));return;}
    const form=el('form'),reason=field(form,'Décrivez le problème','textarea','',{required:true,minlength:20,maxlength:2000,rows:5});
    formAction(form,'Ouvrir le litige',async()=>{await api('/jobs/'+job.id+'/dispute','POST',{reason:reason.value});await reload();});
    dialog('Ouvrir un litige · '+job.title,form);
  }
  async function fill() {
    try {
      if(page==='history') {
        const panelHistory=panel('Historique des activités','Demandes et devis associés à votre compte.');
        const label=el('label','Type'),filter=el('select'),list=el('div');let offset=0;
        for(const [v,t] of [['','Tout'],['demande','Demandes'],['devis','Devis']]) {
          const o=el('option',t);o.value=v;filter.append(o);
        }
        label.append(filter);panelHistory.append(label,list);host.append(panelHistory);
        async function update() {
          const data=await api('/history?'+new URLSearchParams({kind:filter.value,offset:String(offset)}));
          list.replaceChildren();
          if(!data.items.length)list.append(el('p','Aucune activité pour ce filtre.','ws-muted'));
          for(const item of data.items) {
            const actions=[];
            if(item.kind==='document' && !demo) {
              const a=el('a','Télécharger le PDF','ws-outline');a.href='/api/billing/documents/'+item.id;actions.push(a);
            }
            list.append(row(item.title,item.kind+' · '+({open:'En cours',assigned:'Attribué',completed:'Terminé',cancelled:'Annulé',hidden:'Masqué',declined:'Non retenu'}[item.status]||item.status)+' · '+when(item.created_at),actions));
          }
          if(offset)list.append(button('Page précédente',()=>{offset=Math.max(0,offset-50);update();}));
          if(data.next!==null)list.append(button('Page suivante',()=>{offset=data.next;update();}));
        }
        filter.addEventListener('change',()=>{offset=0;update().catch(e=>list.replaceChildren(el('p',e.message,'ws-error')));});
        await update();
      }
      if(page==='calendar') {
        const data=await api('/calendar'), p=panel('Réservations','Les horaires affichés sont ceux de Paris.');
        if(!data.bookings.length)p.append(el('p','Aucune réservation pour le moment.','ws-muted'));
        for(const b of data.bookings)p.append(row(b.title || 'Prestation',when(b.startsAt)+' – '+when(b.endsAt)+' · '+(labels[b.status] || b.status)));
        host.append(p);
        if(role==='provider') {
          const slots=panel('Mes disponibilités','Ajoutez des plages sur les 90 prochains jours, en heure de Paris.');
          const form=el('form'),start=field(form,'Début','datetime-local','',{required:true}),end=field(form,'Fin','datetime-local','',{required:true});
          formAction(form,'Ajouter la disponibilité',async()=>{
            await api('/calendar','POST',{startsAt:parisInstant(start.value),endsAt:parisInstant(end.value)});await reload();
          });slots.append(form);
          for(const s of data.slots)slots.append(row(when(s.startsAt), 'Jusqu’à '+when(s.endsAt),
            [button('Retirer',guarded(async()=>{await api('/calendar/'+s.id+'/remove','POST',{});await reload();}))]));
          host.append(slots);
        }
        const work=await api('/operations'), actions=panel('Prestations et créneaux');
        const items=work.items.filter(j=>['paid','partially_refunded'].includes(j.payment_status));
        if(!items.length)actions.append(el('p','Aucune prestation payée disponible.','ws-muted'));
        for(const j of items)actions.append(row(j.title, j.status==='completed'?'Terminée':'Prestation payée',
          [button('Consulter le créneau',guarded(()=>booking(j)))]));
        host.append(actions);
      } else if(page==='billing') {
        const [docs,profile]=await Promise.all([api('/billing/documents'),api('/billing/profile')]);
        const p=panel('Documents','Les documents sont accessibles uniquement aux participants de la prestation.');
        if(!docs.items.length)p.append(el('p','Aucun document émis pour le moment.','ws-muted'));
        for(const d of docs.items) {
          const actions=[];
          if(demo)actions.push(button('Aperçu',()=>dialog('Document fictif',el('p',d.number))));
          else {const a=el('a','Télécharger le PDF','ws-outline');a.href='/api/billing/documents/'+d.id;actions.push(a);}
          p.append(row(d.number+' · '+(labels[d.kind] || d.kind),d.title+' · '+when(d.createdAt),actions));
        }
        host.append(p);
        if(member.kind==='particulier') {
          const d=profile.profile || {}, settings=panel('Adresse de facturation',
            'Ces informations privées servent à établir les documents relatifs à la commission Mon intervenant.');
          const form=el('form'),name=field(form,'Nom complet','text',d.fullName || '',{required:true,minlength:3,maxlength:120}),
            address=field(form,'Adresse de facturation complète','text',d.address || '',{required:true,minlength:8,maxlength:200});
          formAction(form,'Enregistrer l’adresse',async()=>{await api('/billing/profile','POST',{fullName:name.value,address:address.value});await reload();});
          settings.append(form);host.append(settings);
        }
        if(member.kind==='professionnel') {
          const d=profile.profile || {}, settings=panel('Informations de facturation',
            'Ces informations servent aux documents émis pour vos prestations. Vérifiez-les avant d’autoriser le mandat.');
          const form=el('form'),legal=field(form,'Forme juridique','text',d.legalForm || '',{required:true,maxlength:40}),
            capital=field(form,'Capital social, si applicable','text',d.capital || '',{maxlength:60}),
            registration=field(form,'Immatriculation au registre, si applicable','text',d.registration || '',{maxlength:120}),
            vat=field(form,'Régime de TVA','select',d.vatMode || 'exempt',{choices:[['exempt','TVA non applicable'],['vat','TVA applicable']]}),
            vatNumber=field(form,'Numéro de TVA intracommunautaire','text',d.vatNumber || '',{maxlength:20}),
            exemption=field(form,'Mention légale si TVA non applicable','text',d.exemption || '',{maxlength:200}),
            discount=field(form,'Conditions d’escompte','text',d.discountTerms || '',{required:true,maxlength:160}),
            late=field(form,'Pénalités de retard','text',d.lateTerms || '',{required:true,maxlength:240}),
          mandate=field(form,'J’autorise Mon intervenant à émettre les factures de prestations en mon nom, dans une série dédiée.','checkbox','',{checked:Boolean(d.mandateAt || d.mandate)});
          function taxFields(){vatNumber.required=vat.value==='vat';vatNumber.disabled=vat.value!=='vat';
            exemption.required=vat.value==='exempt';exemption.disabled=vat.value!=='exempt';capital.required=legal.value.trim().toUpperCase()!=='EI';}
          vat.addEventListener('change',taxFields);legal.addEventListener('input',taxFields);taxFields();
          formAction(form,'Enregistrer la facturation',async()=>{
            await api('/billing/profile','POST',{legalForm:legal.value,capital:capital.value,registration:registration.value,vatMode:vat.value,
              vatNumber:vatNumber.value,exemption:exemption.value,discountTerms:discount.value,lateTerms:late.value,mandate:mandate.checked});
            await reload();
          });settings.append(form);host.append(settings);
        }
      } else if(page==='disputes') {
        const data=await api('/operations'), p=panel('Litiges de mes prestations',
          'Un litige peut être ouvert par les participants après confirmation du paiement.');
        const items=data.items.filter(j=>['paid','partially_refunded','refunded','review'].includes(j.payment_status));
        if(!items.length)p.append(el('p','Aucune prestation concernée.','ws-muted'));
        for(const j of items)p.append(row(j.title,j.dispute_status?(labels[j.dispute_status] || j.dispute_status):'Aucun litige',
          [button(j.dispute_id?'Consulter':'Ouvrir un litige',guarded(()=>dispute(j)))]));
        host.append(p);
      }
    } catch(e) {host.append(el('p',e.message,'ws-error'));}
  }
  await fill();
}
