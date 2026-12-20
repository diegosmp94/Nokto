import { randomUUID } from 'node:crypto';

const fail = (status,message) => Object.assign(new Error(message),{status});
const clean = (v,max=200) => typeof v==='string' ? v.trim().slice(0,max) : '';
const stamp = () => new Date().toISOString();
const yearOf = value => new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',year:'numeric'}).format(new Date(value));
const euros = n => new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(n/100);
const dateFr = value => new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris'}).format(new Date(value));

export function validateBillingProfile(input, member) {
  if (member.kind!=='professionnel' || !/^\d{14}$/.test(member.siret || '') || !member.business_name || !member.business_address)
    throw fail(400,'Complétez d’abord votre identité professionnelle.');
  const legalForm=clean(input.legalForm,40), capital=clean(input.capital,60), registration=clean(input.registration,120);
  const vatMode=clean(input.vatMode,20), vatNumber=clean(input.vatNumber,20).replace(/\s/g,'').toUpperCase();
  const exemption=clean(input.exemption,200), lateTerms=clean(input.lateTerms,240), discountTerms=clean(input.discountTerms,160);
  if (legalForm.length<2 || (legalForm.toUpperCase()!=='EI' && !capital) ||
      !['vat','exempt'].includes(vatMode) || (vatMode==='vat' && (!/^FR[A-Z0-9]{2}\d{9}$/.test(vatNumber) || vatNumber.slice(4)!==member.siret.slice(0,9))) ||
      (vatMode==='exempt' && exemption.length<8) || lateTerms.length<8 || discountTerms.length<4)
    throw fail(400,'Complétez la forme, le capital si applicable, la TVA et les conditions de règlement.');
  return {legalForm,capital,registration,vatMode,vatNumber:vatMode==='vat'?vatNumber:'',exemption:vatMode==='exempt'?exemption:'',
    lateTerms,discountTerms,mandate:input.mandate===true};
}

export function platformBillingProfile(business,input) {
  if (!input) return null;
  if (!business || !/^\d{9}$/.test(business.siren || '')) throw new Error('Identité de l’exploitant requise pour la facturation.');
  const p=validateBillingProfile({...input,legalForm:business.legalForm},{kind:'professionnel',business_name:business.legalName,
    business_address:business.registeredOffice,siret:business.siren+'00000'});
  if (input.commissionTaxTreatment!=='included' || !Number.isSafeInteger(input.commissionVatBps) || input.commissionVatBps<0 || input.commissionVatBps>10000 || (p.vatMode==='exempt' && input.commissionVatBps!==0) || (p.vatMode==='vat' && input.commissionVatBps===0)) throw new Error('Confirmez le traitement fiscal de la commission TTC.');
  return {name:business.legalName,address:business.registeredOffice,siren:business.siren,siret:'',
    kind:'professionnel',...p,commissionVatBps:input.commissionVatBps};
}
export function createBilling({db,platformBilling=null}) {
  const one=(sql,...args)=>db.prepare(sql).get(...args);
  const all=(sql,...args)=>db.prepare(sql).all(...args);
  const run=(sql,...args)=>db.prepare(sql).run(...args);
  db.exec(`
    CREATE TABLE IF NOT EXISTS billing_profiles (
      member_id TEXT PRIMARY KEY REFERENCES members(id), details TEXT NOT NULL, mandate_at TEXT, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS billing_snapshots (
      job_id TEXT PRIMARY KEY REFERENCES jobs(id), data TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS billing_issuer_sequences (
      issuer_key TEXT NOT NULL, year TEXT NOT NULL, last_number INTEGER NOT NULL,
      PRIMARY KEY(issuer_key,year)
    );
    CREATE TABLE IF NOT EXISTS platform_billing_sequences (
      year TEXT PRIMARY KEY, last_number INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS platform_billing_documents (
      id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id), recipient_id TEXT NOT NULL REFERENCES members(id),
      kind TEXT NOT NULL, number TEXT NOT NULL UNIQUE, reference TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL,
      UNIQUE(job_id,kind,reference)
    );
    CREATE TABLE IF NOT EXISTS billing_documents (
      id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id), issuer_id TEXT NOT NULL REFERENCES members(id),
      client_id TEXT NOT NULL REFERENCES members(id), kind TEXT NOT NULL, number TEXT NOT NULL,
      reference TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL,
      UNIQUE(issuer_id,number), UNIQUE(job_id,kind,reference)
    );
  `);
  for (const table of ['billing_documents','platform_billing_documents']) {
    if (!all('PRAGMA table_info('+table+')').some(c=>c.name==='pdf')) db.exec('ALTER TABLE '+table+' ADD COLUMN pdf BLOB');
    for (const row of all('SELECT id,data FROM '+table+' WHERE pdf IS NULL'))
      run('UPDATE '+table+' SET pdf=? WHERE id=?',invoicePdf(JSON.parse(row.data)),row.id);
  }
  function profile(memberId) {
    const row=one('SELECT details,mandate_at FROM billing_profiles WHERE member_id=?',memberId);
    return row?{...JSON.parse(row.details),mandateAt:row.mandate_at}:null;
  }
  function saveProfile(member,input) {
    if (member.kind==='particulier') {
      const fullName=clean(input.fullName,120), address=clean(input.address,200);
      if (fullName.length<3 || address.length<8) throw fail(400,'Indiquez votre nom complet et votre adresse de facturation.');
      const p={fullName,address};
      run('INSERT INTO billing_profiles VALUES (?,?,NULL,?) ON CONFLICT(member_id) DO UPDATE SET details=excluded.details,mandate_at=NULL,updated_at=excluded.updated_at',
        member.id,JSON.stringify(p),stamp());
      return profile(member.id);
    }
    const p=validateBillingProfile(input,member), previous=profile(member.id);
    const at=p.mandate?(previous?.mandateAt || stamp()):null;
    run('INSERT INTO billing_profiles VALUES (?,?,?,?) ON CONFLICT(member_id) DO UPDATE SET details=excluded.details,mandate_at=excluded.mandate_at,updated_at=excluded.updated_at',
      member.id,JSON.stringify(p),at,stamp());
    return profile(member.id);
  }
  function invalidate(memberId) { run('DELETE FROM billing_profiles WHERE member_id=?',memberId); }
  function party(m,p) {
    return {name:m.kind==='professionnel'?m.business_name:(p?.fullName || m.name),address:m.kind==='professionnel'?m.business_address:(p?.address || m.city),
      siren:m.kind==='professionnel'?m.siret.slice(0,9):'',siret:m.kind==='professionnel'?m.siret:'',
      kind:m.kind,legalForm:p?.legalForm || '',capital:p?.capital || '',registration:p?.registration || '',
      vatNumber:p?.vatNumber || '',vatMode:p?.vatMode || '',exemption:p?.exemption || '',
      lateTerms:p?.lateTerms || '',discountTerms:p?.discountTerms || ''};
  }
  function prepare(job,provider,client,selection,option) {
    const p=profile(provider.id);
    if (provider.kind==='professionnel') {
      if (!p?.mandateAt) throw fail(409,'Le prestataire doit compléter sa facturation et autoriser Mon intervenant à émettre ses factures.');
      validateBillingProfile(p,provider);
      if ((p.vatMode==='vat' && !(option.taxBps>0)) || (p.vatMode==='exempt' && option.taxBps!==0))
        throw fail(409,'Le taux de TVA du devis ne correspond pas au profil de facturation du prestataire.');
    }
    const clientProfile=profile(client.id);
    if (provider.kind==='professionnel' && !clientProfile)
      throw fail(409,'Le demandeur doit compléter ses informations dans Facturation.');
    if (platformBilling && provider.kind==='particulier' && (!p?.fullName || !p?.address))
      throw fail(409,'Le prestataire doit compléter son adresse de facturation.');
    return {title:job.title,category:job.category,platform:platformBilling,provider:party(provider,p),client:party(client,clientProfile),
      mandateAt:p?.mandateAt || null,selection:{lines:selection.lines,subtotal:selection.subtotal,
        discount:selection.discount,tax:selection.tax,total:selection.total,fee:selection.fee},taxBps:option.taxBps || 0};
  }
  function saveSnapshot(jobId,snapshot) {
    run('INSERT INTO billing_snapshots VALUES (?,?)',jobId,JSON.stringify(snapshot));
  }
  function snapshot(jobId) {
    const row=one('SELECT data FROM billing_snapshots WHERE job_id=?',jobId);
    return row?JSON.parse(row.data):null;
  }
  function nextNumber(issuer,at) {
    const year=yearOf(at);
    run('INSERT INTO billing_issuer_sequences VALUES (?,?,1) ON CONFLICT(issuer_key,year) DO UPDATE SET last_number=last_number+1',issuer,year);
    const n=one('SELECT last_number FROM billing_issuer_sequences WHERE issuer_key=? AND year=?',issuer,year).last_number;
    return 'NK-'+year+'-'+String(n).padStart(6,'0');
  }
  // These methods run inside the caller's transaction.
  function issue(jobId,kind,reference='',extra={}) {
    const s=snapshot(jobId);
    const actualKind=s?.provider.kind==='professionnel'?(kind==='payment'?'advance':kind):'receipt';
    if (!s || one('SELECT id FROM billing_documents WHERE job_id=? AND kind=? AND reference=?',jobId,actualKind,reference)) return null;
    const job=one('SELECT owner_id,selected_offer FROM jobs WHERE id=?',jobId);
    const offer=job && one('SELECT member_id FROM offers WHERE id=?',job.selected_offer || '');
    if (!job || !offer) return null;
    const professional=s.provider.kind==='professionnel';
    if (!professional && kind!=='payment') return null;
    const at=stamp();
    const number=professional?nextNumber(s.provider.siren,at):'RECU-'+randomUUID().slice(0,12).toUpperCase();
    const advance=one("SELECT number FROM billing_documents WHERE job_id=? AND kind='advance'",jobId);
    const final=one("SELECT number FROM billing_documents WHERE job_id=? AND kind='final'",jobId);
    const data={...s,kind:actualKind,number,issuedAt:at,serviceAt:extra.serviceAt || at,
      advanceNumber:advance?.number || '',originalNumber:final?.number || advance?.number || '',...extra};
    run('INSERT INTO billing_documents (id,job_id,issuer_id,client_id,kind,number,reference,data,created_at,pdf) VALUES (?,?,?,?,?,?,?,?,?,?)',
      randomUUID(),jobId,offer.member_id,job.owner_id,actualKind,number,reference,JSON.stringify(data),at,invoicePdf(data));
    return number;
  }
  function platformIssue(jobId,kind,reference='',refundAmount=0) {
    const s=snapshot(jobId);
    if (!s?.platform || one('SELECT id FROM platform_billing_documents WHERE job_id=? AND kind=? AND reference=?',jobId,kind,reference)) return;
    const job=one('SELECT selected_offer FROM jobs WHERE id=?',jobId);
    const provider=job && one('SELECT member_id FROM offers WHERE id=?',job.selected_offer || '');
    if (!provider) return;
    const gross=kind==='commission-credit'?Math.round(s.selection.fee*refundAmount/s.selection.total):s.selection.fee;
    if (gross<=0) return;
    const at=stamp(),year=yearOf(at);
    run('INSERT INTO platform_billing_sequences VALUES (?,1) ON CONFLICT(year) DO UPDATE SET last_number=last_number+1',year);
    const n=one('SELECT last_number FROM platform_billing_sequences WHERE year=?',year).last_number;
    const number='NOKTO-'+year+'-'+String(n).padStart(6,'0');
    const original=one("SELECT number FROM platform_billing_documents WHERE job_id=? AND kind='commission'",jobId);
    const rate=s.platform.vatMode==='vat'?s.platform.commissionVatBps:0;
    const base=Math.round(gross*10000/(10000+rate));
    const data={kind,number,issuedAt:at,serviceAt:at,title:'Commission de mise en relation · '+s.title,
      category:'Service de mise en relation',provider:s.platform,client:s.provider,taxBps:rate,originalNumber:original?.number || '',
      refundReference:reference,refundAmount:gross,selection:{lines:[{label:'Commission de mise en relation',
        quantityMilli:1000,unitCents:base,total:base,billingUnit:'prestation'}],subtotal:base,discount:0,tax:gross-base,total:gross}};
    run('INSERT INTO platform_billing_documents (id,job_id,recipient_id,kind,number,reference,data,created_at,pdf) VALUES (?,?,?,?,?,?,?,?,?)',
      randomUUID(),jobId,provider.member_id,kind,number,reference,JSON.stringify(data),at,invoicePdf(data));
  }
  function onPayment(jobId) { issue(jobId,'payment');platformIssue(jobId,'commission'); }
  function onComplete(jobId) { return issue(jobId,'final'); }
  function onRefund(jobId,refundId,amount) {
    issue(jobId,'credit',refundId,{refundAmount:amount,refundReference:refundId});
    platformIssue(jobId,'commission-credit',refundId,amount);
  }
  function list(memberId) {
    const rows=[...all('SELECT id,job_id,kind,number,created_at,data FROM billing_documents WHERE issuer_id=? OR client_id=?',memberId,memberId),
      ...all('SELECT id,job_id,kind,number,created_at,data FROM platform_billing_documents WHERE recipient_id=?',memberId)];
    return rows.sort((a,b)=>b.created_at.localeCompare(a.created_at)).map(r=>({id:r.id,jobId:r.job_id,kind:r.kind,number:r.number,
      createdAt:r.created_at,title:JSON.parse(r.data).title}));
  }
  function document(memberId,docId) {
    const row=one('SELECT data,number,pdf FROM billing_documents WHERE id=? AND (issuer_id=? OR client_id=?)',docId,memberId,memberId) ||
      one('SELECT data,number,pdf FROM platform_billing_documents WHERE id=? AND recipient_id=?',docId,memberId);
    if (!row) throw fail(404,'Document introuvable.');
    return {data:JSON.parse(row.data),number:row.number,pdf:Buffer.from(row.pdf)};
  }
  function pendingCount() {
    return one(`SELECT count(*) AS n FROM payment_orders p LEFT JOIN billing_snapshots s ON s.job_id=p.job_id
      WHERE p.status IN ('paid','partially_refunded','refunded') AND s.job_id IS NULL`).n;
  }
  return {profile,saveProfile,invalidate,prepare,saveSnapshot,onPayment,onComplete,onRefund,list,document,pendingCount};
}

export function invoicePdf(d) {
  const heading={advance:'Facture d’acompte (100 %)',final:'Facture de solde',credit:'Avoir',receipt:'Reçu de paiement',commission:'Facture de commission', 'commission-credit':'Avoir sur commission'}[d.kind] || 'Document';
  const lines=[heading, d.number, 'Émise le '+dateFr(d.issuedAt), '','PRESTATAIRE',
    d.provider.name,d.provider.address];
  if (d.provider.siren) lines.push('SIREN '+d.provider.siren+(d.provider.siret?' · SIRET '+d.provider.siret:''),
    [d.provider.legalForm,d.provider.capital?'Capital : '+d.provider.capital:'',d.provider.registration].filter(Boolean).join(' · '));
  if (d.provider.vatNumber) lines.push('TVA intracommunautaire : '+d.provider.vatNumber);
  lines.push('','CLIENT',d.client.name,d.client.address);
  if (d.client.siren) lines.push('SIREN '+d.client.siren);
  if (d.client.vatNumber) lines.push('TVA intracommunautaire : '+d.client.vatNumber);
  lines.push('','PRESTATION',d.title+' · '+d.category,'Date : '+dateFr(d.serviceAt));
  if (['credit','commission-credit'].includes(d.kind)) {
    const base=Math.round(d.refundAmount*(d.selection.total-d.selection.tax)/d.selection.total);
    lines.push('Réduction HT : '+euros(base),'TVA : '+euros(d.refundAmount-base),
      'Avoir TTC : '+euros(d.refundAmount),'Référence du remboursement : '+d.refundReference);
    if (d.originalNumber || d.advanceNumber) lines.push('Document lié : '+(d.originalNumber || d.advanceNumber));
  } else {
    for (const l of d.selection.lines) lines.push(l.label+' · '+(l.quantityMilli/1000).toLocaleString('fr-FR')+' '+
      (l.billingUnit==='heure'?'h':'prestation(s)')+' × '+euros(l.unitCents)+' = '+euros(l.total));
    lines.push('Sous-total HT : '+euros(d.selection.subtotal),'Remise HT : '+euros(d.selection.discount),
      'TVA '+(d.taxBps/100).toLocaleString('fr-FR')+' % : '+euros(d.selection.tax),
      'Total TTC : '+euros(d.selection.total));
    if (d.kind==='final' && d.advanceNumber) lines.push('Acompte déjà réglé ('+d.advanceNumber+') : '+euros(d.selection.total),'Reste à payer : '+euros(0));
    else lines.push('Réglé : '+euros(d.selection.total));
  }
  if (d.provider.exemption && d.kind!=='receipt') lines.push(d.provider.exemption);
  if (d.kind!=='receipt') lines.push('Échéance : règlement reçu','Escompte : '+d.provider.discountTerms,
    'Pénalités de retard : '+d.provider.lateTerms,'Indemnité forfaitaire de recouvrement entre professionnels : 40 €.',
    d.kind.startsWith('commission')?'Facturation de la commission de Mon intervenant.':'Émis par Mon intervenant au nom et pour le compte du prestataire.');
  else lines.push('Ce reçu confirme le paiement. Il ne constitue pas une facture professionnelle.');
  const normalized=s=>String(s || '').replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim();
  const wrap=s=>{ const words=normalized(s).split(' '), out=[];let line='';
    for (const word of words) { if (line && (line+' '+word).length>85) {out.push(line);line='';}
      if (word.length>85) { if(line){out.push(line);line='';} for(let i=0;i<word.length;i+=85)out.push(word.slice(i,i+85)); }
      else line+=(line?' ':'')+word; }
    if(line || !out.length)out.push(line);return out; };
  const rows=lines.flatMap(wrap), pages=[];
  for(let i=0;i<rows.length;i+=48) pages.push(rows.slice(i,i+48));
  const map={'€':0x80,'œ':0x9c,'Œ':0x8c,'’':0x92,'‘':0x91,'“':0x93,'”':0x94,'–':0x96,'—':0x97,'…':0x85,'×':0xd7};
  const hex=s=>Buffer.from([...s].map(c=>map[c] ?? (c.codePointAt(0)<=255?c.charCodeAt(0):63))).toString('hex');
  const objects=[null,'<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  const pageIds=[];
  for (let i=0;i<pages.length;i++) {
    const pageId=objects.length, streamId=pageId+1;pageIds.push(pageId);
    const stream='BT /F1 11 Tf 48 790 Td 14 TL '+pages[i].map((s,j)=>(j?'T* ':'')+'<'+hex(s)+'> Tj').join('\n')+
      '\nET\nBT /F1 9 Tf 48 35 Td <'+hex('Mon intervenant · '+(i+1)+' / '+pages.length)+'> Tj ET';
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents '+streamId+' 0 R >>',
      '<< /Length '+Buffer.byteLength(stream,'latin1')+' >>\nstream\n'+stream+'\nendstream');
  }
  objects[2]='<< /Type /Pages /Count '+pages.length+' /Kids ['+pageIds.map(n=>n+' 0 R').join(' ')+'] >>';
  let pdf='%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', offsets=[0];
  for(let i=1;i<objects.length;i++){offsets.push(Buffer.byteLength(pdf,'latin1'));pdf+=i+' 0 obj\n'+objects[i]+'\nendobj\n';}
  const xref=Buffer.byteLength(pdf,'latin1');
  pdf+='xref\n0 '+objects.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+
    'trailer\n<< /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
  return Buffer.from(pdf,'latin1');
}
