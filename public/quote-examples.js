export function exampleComparison() {
  const formula=(id,label,days,price)=>({id,label,days,note:'Exemple fictif · intervention et fournitures à confirmer',discountBps:0,taxBps:0,
    lines:[{id:id+'-base',label:'Main-d’œuvre',billingUnit:'heure',quantityMilli:2000,unitCents:Math.round(price/2),optional:false},
      {id:id+'-extra',label:'Déplacement supplémentaire',billingUnit:'prestation',quantityMilli:1000,unitCents:2500,optional:true}]});
  return {job:{budgetMax:25000},offers:[
    {id:'a',name:'Atelier Démo A',rating:4.8,reviewCount:18,message:'Intervention en journée.',formulas:[formula('a1','Essentielle',3,18000),formula('a2','Complète',2,22000)]},
    {id:'b',name:'Atelier Démo B',rating:4.6,reviewCount:12,message:'Intervention sur rendez-vous.',formulas:[formula('b1','Standard',5,19500)]}
  ]};
}
