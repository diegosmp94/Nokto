'use strict';
// Local-only demonstration data. Nothing is sent to a server.
(() => {
  const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12,'0');
  const ago = n => new Date(Date.now() - n * 86400000).toISOString();
  const providers = [
    { id:id(1),name:'Camille Martin',business_name:'Atelier Démo Cuisine',business_address:'12 rue Exemple',city:'Créteil',siret:'00000000000000',trades:'["Installation de cuisine","Menuiserie"]',professional_status:'pending',verified_at:ago(1) },
    { id:id(2),name:'Alex Bernard',business_name:'Plomberie Démo Paris',business_address:'8 avenue Exemple',city:'Paris',siret:'00000000000001',trades:'["Plomberie"]',professional_status:'approved',verified_at:ago(3) },
    { id:id(3),name:'Lou Petit',business_name:'Électricité Démo',business_address:'3 place Exemple',city:'Vitry-sur-Seine',siret:'00000000000002',trades:'["Électricité"]',professional_status:'pending',verified_at:ago(2) }
  ];
  const members = [...providers.map(p => ({id:p.id,name:p.name,city:p.city,email:'pro'+p.id.slice(-1)+'@example.org',kind:'professionnel',created_at:p.verified_at})),
    {id:id(4),name:'Morgan Leroy',email:'client@example.org',city:'Créteil',kind:'particulier',created_at:ago(4)}];
  const jobs = [
    {id:id(11),title:'Installer une cuisine',category:'Installation de cuisine',city:'Créteil',status:'open',created_at:ago(0)},
    {id:id(12),title:'Réparer une fuite',category:'Plomberie',city:'Paris',status:'open',created_at:ago(1)},
    {id:id(13),title:'Poser un luminaire',category:'Électricité',city:'Vitry-sur-Seine',status:'assigned',created_at:ago(2)},
    {id:id(14),title:'Monter une bibliothèque',category:'Menuiserie',city:'Créteil',status:'completed',created_at:ago(3)}
  ];
  const reports = [{id:id(21),title:'Réparer une fuite',reason:'Description à vérifier',created_at:ago(1)}];
  const reviews = [{id:id(31),provider:'Plomberie Démo Paris',rating:5,comment:'Intervention réalisée comme prévu.',hidden:0,created_at:ago(3)}];
  const tickets = [{id:id(41),email:'client@example.org',category:'aide',body:'Question sur une demande de devis.',status:'open',created_at:ago(1)}];
  const payments = [{id:id(51),title:'Monter une bibliothèque',amount:24000,fee:2400,status:'paid'}];
  const audit = [{id:id(61),action:'approve-provider',actor:'Administration démo',reason:'Profil de démonstration vérifié',created_at:ago(3)}];
  const disputes=[{id:id(71),title:'Monter une bibliothèque',amount:24000,reason:'Une pièce manque dans le montage réalisé.',
    status:'open',created_at:ago(1)}];
  const lists = { providers,members,jobs,reports,reviews,tickets,payments,audit };
  lists.review_queue=reviews;
  const catalog=['Plomberie','Électricité','Menuiserie','Peinture','Maçonnerie','Rénovation','Ménage','Jardinage','Déménagement','Informatique','Climatisation et chauffage','Carrelage','Montage de meubles','Installation de cuisine','Services à la personne','Autres services'].map(name=>({name,active:1}));
  let elevated = true, auditId = 100, failedMail=true;
  const labels = { 'approve-provider':'approved','reject-provider':'rejected' };
  const lower = x => String(x ?? '').toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  window.MON_INTERVENANT_ADMIN_DEMO = async (path, method, body) => {
    const url = new URL(path,'https://demo.invalid/');
    const route = url.pathname.slice(1);
    if (route === 'session') return {authenticated:true,eligible:true,elevated};
    if (route === 'elevate' && method === 'POST') { elevated = true; return {ok:true}; }
    if (!elevated) throw new Error('Console verrouillée.');
    if (route === 'lock' && method === 'POST') { elevated = false; return {ok:true}; }
    if (route === 'performance') {
      const minutes=Number(url.searchParams.get('minutes')) === 60 ? 60 : 15;
      const series=Array.from({length:minutes},(_,i) => ({
        time:new Date(Math.floor(Date.now()/60000)*60000-(minutes-1-i)*60000).toISOString(),
        requests:12+(i*7%19),errors:0,p50:35+(i*3%18),p95:72+(i*13%65)
      }));
      return {technical:{minutes,requests:series.reduce((n,x) => n+x.requests,0),errors:0,p50:43,p95:112,
        runtime:{heapPercent:43,heapMB:52,rssMB:124,loopP95:22,loopUtilization:18},alerts:[],series,
        browser:['Accueil','Espace membre'].map((page,i)=>({page,visits:32-i*12,load:{p75:540+i*90},
          lcp:{p75:820+i*120},cls:{p75:.035+i*.01},interaction:{p75:64+i*16}})),
        byRoute:[{route:'Annuaire',requests:140,p95:92,errors:0},{route:'Demandes',requests:95,p95:112,errors:0}]},
        business:{days:30,total:12,assigned:8,completed:6,answered:10,firstResponseMinutes:24,
          reviewCount:5,averageRating:4.8,paid:6,volume:144000,fees:14400}};
    }
    if(route==='market') return {jobs:{total:18,assigned:12,completed:8,cancelled:2},quotes:{total:28,covered:15},
      finance:{payments:8,gross:216000,fees:21600,refunds:12000,feeRefunds:1200},
      categories:[{category:'Plomberie',jobs:10,assigned:7,completed:5},{category:'Menuiserie',jobs:8,assigned:5,completed:3}],
      operations:{disputes:disputes.filter(d=>d.status==='open').length,upcomingBookings:3,paymentsToReview:0,legacyBilling:0},
      delivery:{pending:2,failed:failedMail?1:0},failures:failedMail?[{id:id(72),created_at:ago(1),attempts:8}]:[]};
    if(route==='disputes')return {items:disputes};
    if(/^disputes\/[^/]+\/decision$/.test(route) && method==='POST'){
      const d=disputes.find(x=>x.id===route.split('/')[1]);if(!d)throw new Error('Litige introuvable.');
      d.status=body.decision==='reject'?'rejected':'refunded';return {status:d.status};
    }
    if(/^notifications\/[^/]+\/retry$/.test(route) && method==='POST'){failedMail=false;return {ok:true};}
    if(route==='conversions')return {days:Number(url.searchParams.get('days')) || 30,
      counts:{search:138,profile_view:82,favorite_add:21},jobs:{created:18,assigned:12,completed:8}};
    if(route==='catalog' && method==='GET')return catalog;
    if(route==='catalog' && method==='POST'){
      if(!body?.name || (body.reason || '').trim().length<5)throw new Error('Nom et motif requis.');
      const item=catalog.find(c=>lower(c.name)===lower(body.name));
      if(body.operation==='add'){if(item)throw new Error('Métier existant.');catalog.push({name:body.name,active:1});}
      else {if(!item)throw new Error('Métier introuvable.');item.active=Number(body.operation==='enable');}
      audit.unshift({id:id(auditId++),action:'catalog-'+body.operation,actor:'Administration démo',reason:body.reason,created_at:ago(0)});
      return {ok:true};
    }
    if (route === 'pricing') return {days:90,
      quotes:[{category:'Plomberie',n:24,providers:8,p25:12000,p50:18500,p75:26000},
        {category:'Menuiserie',n:18,providers:7,p25:21000,p50:31000,p75:42000}],
      paid:[{category:'Plomberie',n:12,providers:6,p25:13500,p50:19000,p75:27500}]};
    if (route === 'overview') {
      const counts = [2,3,1,4,3,6,5,3,7,5,8,6,9,7];
      return {members:members.filter(m => !m.suspended_at).length,openJobs:jobs.filter(j => j.status === 'open').length,
        pendingProviders:providers.filter(p => p.professional_status === 'pending' && !p.suspended_at).length,
        openTickets:tickets.filter(t => t.status === 'open').length,reports:reports.filter(r => !r.resolved_at).length,
        volume:payments.filter(p => p.status === 'paid').reduce((n,p) => n+p.amount,0),
        fees:payments.filter(p => p.status === 'paid').reduce((n,p) => n+p.fee,0),
        series:counts.map((count,i) => ({day:ago(13-i).slice(0,10),count})),recent:jobs.slice(0,5)};
    }
    if (route === 'list') {
      const section = url.searchParams.get('section'), q = lower(url.searchParams.get('q')), status = url.searchParams.get('status');
      if (!Object.hasOwn(lists,section)) throw new Error('Section inconnue.');
      const offset = Math.max(0,Number(url.searchParams.get('offset')) || 0);
      const rows = lists[section].filter(x => (!q || lower(Object.values(x).join(' ')).includes(q)) &&
        (!status || (x.status || x.professional_status) === status));
      return {items:rows.slice(offset,offset+50),next:rows.length > offset+50 ? offset+50 : null};
    }
    if (route === 'actions' && method === 'POST') {
      const {action,targetId,reason} = body || {};
      const target = section => lists[section].find(x => x.id === targetId);
      if (typeof reason !== 'string' || reason.trim().length < 5) throw new Error('Motif requis.');
      let item;
      if (Object.hasOwn(labels,action)) {
        item = target('providers'); if (item) { item.professional_status = labels[action];
          const member = target('members'); if (member) member.professional_status = labels[action]; }
      } else if (['suspend-member','restore-member'].includes(action)) {
        item = target('members'); if (item) { item.suspended_at = action === 'suspend-member' ? ago(0) : null;
          const provider = target('providers'); if (provider) provider.suspended_at = item.suspended_at; }
      } else if (['hide-job','restore-job'].includes(action)) { item = target('jobs'); if (item) item.status = action === 'hide-job' ? 'hidden' : 'open'; }
      else if (['hide-review','restore-review'].includes(action)) { item = target('reviews'); if (item) item.hidden = action === 'hide-review' ? 1 : 0; }
      else if (action === 'close-review-report') { item=target('reviews'); if(item)lists.review_queue=[]; }
      else if (action === 'close-ticket') { item = target('tickets'); if (item) item.status = 'closed'; }
      else if (action === 'resolve-report') { item = target('reports'); if (item) item.resolved_at = ago(0); }
      if (!item) throw new Error('Élément introuvable.');
      audit.unshift({id:id(auditId++),action,actor:'Administration démo',reason:reason.trim(),created_at:ago(0)});
      return {ok:true};
    }
    throw new Error('Action inconnue.');
  };
})();
