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
  let unread=2, serial=100;
  window.NOKTO_WORKSPACE_DEMO=async (path,method,body) => {
    if (path==='/me') return {member};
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
