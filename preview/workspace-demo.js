'use strict';
// Fictional data held only in this page's memory.
(() => {
  const id=n => '00000000-0000-4000-8000-' + String(n).padStart(12,'0');
  const ago=n => new Date(Date.now()-n*86400000).toISOString();
  const member={id:id(1),name:'Camille',city:'Créteil',kind:'professionnel',verified:true,termsAccepted:true,
    professionalStatus:'approved',trades:['Plomberie','Montage de meubles']};
  const jobs=[
    {id:id(10),title:'Installer une cuisine',category:'Installation de cuisine',city:'Créteil',status:'open',created_at:ago(0)},
    {id:id(11),title:'Monter une bibliothèque',category:'Montage de meubles',city:'Paris',status:'completed',created_at:ago(3)}
  ];
  const incoming=[{id:id(12),title:'Changer un robinet',category:'Plomberie',city:'Créteil',status:'open',created_at:ago(1)}];
  const opportunities=[
    {id:id(13),title:'Réparer une fuite',category:'Plomberie',city:'Créteil',description:'Fuite sous le lavabo de la salle de bains.',created_at:ago(0)},
    {id:id(14),title:'Monter une armoire',category:'Montage de meubles',city:'Vitry-sur-Seine',description:'Assemblage d’une armoire à deux portes.',created_at:ago(1)}
  ];
  const offers=[
    {id:id(20),job_id:id(10),title:'Installer une cuisine',provider_name:'Atelier Démo',mine:true,status:'open',price_cents:65000},
    {id:id(21),job_id:id(11),title:'Monter une bibliothèque',author_name:'Morgan Démo',mine:false,status:'assigned',price_cents:12000}
  ];
  const messages=new Map(), categories=['Plomberie','Électricité','Menuiserie','Montage de meubles','Installation de cuisine','Autres services'];
  const slots=[{id:id(70),startsAt:new Date(Date.now()+86400000).toISOString(),
    endsAt:new Date(Date.now()+86400000+3*3600000).toISOString()}];
  const bookings=[], disputes=[], documents=[{id:id(71),number:'NK-DEMO-000001',kind:'final',title:'Monter une bibliothèque',createdAt:ago(3)}];
  let billingProfile=null;
  let unread=2, serial=100;
  window.MON_INTERVENANT_WORKSPACE_DEMO=async (path,method,body) => {
    if (path==='/me') return {member};
    if(path.startsWith('/history?')) {
      const params=new URLSearchParams(path.split('?')[1]),kind=params.get('kind');
      const items=[...jobs.map(j=>({kind:'demande',id:j.id,title:j.title,status:j.status,created_at:j.created_at})),
        ...offers.map(o=>({kind:'devis',id:o.id,title:o.title,status:o.status,created_at:ago(1)})),
        ...documents.map(d=>({kind:'document',id:d.id,title:d.title,status:d.kind,created_at:d.createdAt}))];
      return {items:items.filter(i=>!kind || i.kind===kind).sort((a,b)=>b.created_at.localeCompare(a.created_at)),next:null};
    }
    if (path==='/billing/profile') {
      if(method==='POST')billingProfile={...body,mandateAt:body.mandate?new Date().toISOString():null};
      return {profile:billingProfile};
    }
    if (path==='/billing/documents') return {items:documents};
    if (path==='/calendar') {
      if(method==='POST'){slots.push({id:id(serial++),...body});return {ok:true};}
      return {slots,bookings};
    }
    if (/^\/calendar\/[^/]+\/remove$/.test(path) && method==='POST') {
      const i=slots.findIndex(s=>s.id===path.split('/')[2]);if(i>=0)slots.splice(i,1);return {ok:true};
    }
    if (path==='/operations') return {items:[
      {id:id(11),title:'Monter une bibliothèque',status:'completed',payment_status:'paid',
        dispute_id:disputes[0]?.id,dispute_status:disputes[0]?.status},
      {id:id(15),title:'Installer une étagère',status:'assigned',payment_status:'paid'}]};
    const bookingMatch=path.match(/^\/jobs\/([^/]+)\/booking(?:\/(cancel))?(?:\?duration=(\d+))?$/);
    if(bookingMatch) {
      const jobId=bookingMatch[1],duration=Number(bookingMatch[3] || body?.durationMinutes || 60);
      let b=bookings.find(x=>x.jobId===jobId && x.status==='booked');
      if(method==='POST' && bookingMatch[2]){if(b)b.status='cancelled';return {ok:true};}
      if(method==='POST'){
        b={id:id(serial++),jobId,slotId:body.slotId,startsAt:body.startsAt,
          endsAt:new Date(Date.parse(body.startsAt)+duration*60000).toISOString(),status:'booked',title:'Installer une étagère'};
        bookings.push(b);return {ok:true};
      }
      const options=slots.filter(s=>Date.parse(s.endsAt)-Date.parse(s.startsAt)>=duration*60000)
        .map(s=>({slotId:s.id,startsAt:s.startsAt,endsAt:new Date(Date.parse(s.startsAt)+duration*60000).toISOString()}));
      return {booking:b || null,options,canBook:!b,canCancel:Boolean(b)};
    }
    const disputeMatch=path.match(/^\/jobs\/([^/]+)\/dispute$/);
    if(disputeMatch){
      let d=disputes.find(x=>x.jobId===disputeMatch[1]);
      if(method==='POST'){d={id:id(serial++),jobId:disputeMatch[1],status:'open',reason:body.reason};disputes.push(d);}
      return {dispute:d || null};
    }

    if (path==='/dashboard') return {jobs,incoming,offers};
    if (path==='/workspace') return {canOffer:true,canPublish:true,opportunities,providerStats:{sent:offers.filter(o=>!o.mine).length,
      accepted:offers.filter(o=>!o.mine && o.status==='assigned').length,completed:0,reviewCount:8,rating:4.8}};
    if (path==='/notifications') return {unread,items:[{body:'Une proposition a été reçue pour installer une cuisine.'},{body:'Votre profil a été validé.'}]};
    if (path==='/action') return {categories};
    if (path==='/publish' && method==='POST') {
      jobs.unshift({id:id(serial++),title:body.title,category:body.category,city:body.city,status:'open',created_at:ago(0)}); return {ok:true};
    }
    if (path==='/offer' && method==='POST') {
      const job=[...opportunities,...incoming].find(j=>j.id===body.id);
      if (!job) throw new Error('Demande introuvable.');
      offers.unshift({id:id(serial++),job_id:job.id,title:job.title,author_name:'Client Démo',mine:false,status:'open',price_cents:body.price});
      const index=opportunities.indexOf(job); if (index>=0) opportunities.splice(index,1);
      return {ok:true};
    }
    if (/^\/jobs\/[^/]+\/review$/.test(path) && method==='POST') {
      const job=jobs.find(j=>j.id===path.split('/')[2]);
      if (!job || job.status!=='completed' || job.reviewed) throw new Error('Évaluation indisponible.');
      job.reviewed=true; return {ok:true};
    }
    if (path==='/profile' && method==='POST') { member.name=body.name; member.city=body.city; return {ok:true}; }
    if (path.startsWith('/messages/')) {
      const key=path.slice(10), list=messages.get(key) || [{body:'Bonjour, je suis disponible pour cette intervention.',mine:false}];
      if (method==='POST') { list.push({body:body.body,mine:true}); messages.set(key,list); }
      return {messages:list};
    }
    if (path==='/read' && method==='POST') { unread=0; return {ok:true}; }
    throw new Error('Action de démonstration inconnue.');
  };
})();
