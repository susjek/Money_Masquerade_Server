const crypto={randomBytes:n=>({toString:()=>Array.from({length:n*2},()=>'0123456789abcdef'[Math.random()*16|0]).join('')})};
// Money Masquerade — servidor autoritativo (HTTP + WebSocket). Toda la lógica y los datos privados viven aquí.
const FAST=typeof FASTMODE!=='undefined';
const CFG={currency:'CLP',rounds:7,negSec:150,actSec:60,resSec:FAST?1:12}; // moneda: solo cambia fmt() en el cliente
const rnd=(a,b)=>a+Math.random()*(b-a),pick=a=>a[Math.floor(Math.random()*a.length)],uid=()=>crypto.randomBytes(6).toString('hex'),R=Math.round;
const shuffle=a=>a.map(x=>[Math.random(),x]).sort((p,q)=>p[0]-q[0]).map(x=>x[1]);
const ROLES={
 estudiante:{n:'El estudiante',d:'Ingreso bajo, pero estudiar le cuesta 25% menos: apuesta por su desarrollo.',cash:165000,sav:0,debt:0,inc:200000,exp:180000,edu:2},
 profesional:{n:'El profesional',d:'Sueldo alto y estable, pero con gastos fijos muy elevados.',cash:95000,sav:0,debt:0,inc:315000,exp:300000,edu:3},
 endeudado:{n:'El endeudado',d:'Parte con una deuda elevada, pero paga la mitad de interés sobre ella durante las 3 primeras rondas.',cash:105000,sav:0,debt:180000,inc:295000,exp:248000,edu:2},
 ahorrador:{n:'El ahorrador',d:'Parte con una reserva importante de ahorros que lo protege de las emergencias.',cash:54000,sav:200000,debt:0,inc:223000,exp:205000,edu:2},
 emprendedor:{n:'El emprendedor',d:'Aprovecha mejor los negocios y oportunidades comerciales, con más riesgo.',cash:95000,sav:0,debt:0,inc:250000,exp:220000,edu:2},
 social:{n:'El social',d:'Consigue mejores condiciones en préstamos y negocios, si otros aceptan.',cash:75000,sav:0,debt:0,inc:260000,exp:230000,edu:2}};
const EXTRA={
 estudiante:{ico:'🎓',col:'#38bdf8',pros:['Estudiar cuesta 25% menos','Más educación: más puntos e ingreso futuro'],cons:['Ingreso bajo: ahorra e invierte con dificultad al inicio','Poco margen mensual'],tip:'Estudia pronto aprovechando el descuento; pide préstamos pequeños solo si de verdad los necesitas.'},
 profesional:{ico:'💼',col:'#f0c35a',pros:['El mayor ingreso del juego','Sueldo estable: los recortes de ingresos no le afectan'],cons:['Gastos fijos casi iguales a su sueldo: ahorra poco','Sin ventajas en estudio, deuda ni negocios'],tip:'Controla tus gastos y usa tu sueldo estable para acumular patrimonio de forma constante.'},
 endeudado:{ico:'⛓️',col:'#fb7185',pros:['50% menos de interés sobre su deuda inicial (rondas 1 a 3)','Buen margen mensual para recuperarse'],cons:['Deuda inicial elevada: patrimonio negativo y puntos penalizados','Muy poco efectivo para invertir'],tip:'Aprovecha las 3 primeras rondas de descuento para pagar deuda; las deudas nuevas no tienen descuento.'},
 ahorrador:{ico:'🏦',col:'#34d399',pros:['Reserva de $200.000 en ahorros','Si sus ahorros cubren una emergencia, paga 30% menos (máx. $25.000)'],cons:['Muy poco efectivo para invertir o estudiar al inicio','Si deja el dinero quieto crece lento (los ahorros rinden solo 1%)'],tip:'Protege tu capital, pero decide cuándo conviene asumir riesgos: el dinero quieto no crece.'},
 emprendedor:{ico:'🚀',col:'#fb923c',pros:['Sus negocios conjuntos rinden +6 puntos (tope total +10)','Las oportunidades comerciales pagan +0,4× su precio base'],cons:['Sus negocios varían más (±12%): pueden dar pérdidas','Sin ventajas fuera de lo comercial'],tip:'Busca socios y subastas comerciales, pero no arriesgues más capital del que puedas perder.'},
 social:{ico:'🎭',col:'#a78bfa',pros:['Como prestatario paga 35% menos de interés (se ve antes de aceptar)','En negocios conjuntos su parte de ganancias es 8 puntos mayor'],cons:['Depende de que otros acepten negociar','Sin ventaja propia en ingresos ni ahorros'],tip:'Construye acuerdos convenientes y cúmplelos: tu reputación sostiene tus condiciones.'}};
for(const k in EXTRA)Object.assign(ROLES[k],EXTRA[k]);
// ===== HABILIDADES DE ROL =====
// Todas las ventajas/desventajas de rol viven aquí como funciones puras sobre el estado del juego.
// En una versión online competitiva, el SERVIDOR debe ser el único que las ejecute (el cliente solo muestra el resultado).
// Valores económicos generales ajustables (el resto de las reglas económicas sigue escrito en resolve()).
const ECON={work:.1,bizBase:.03,studyGain:.035,studyStep:.005,studyMin:.01,mktLo:-.03,mktHi:.09,studyCostStep:.15,invShare:.4};
const BAL={studyDisc:.25,studyFloor:.4,debtDisc:.5,debtRounds:3,emgDisc:.3,emgCap:25000,empBizBonus:.06,empBizNoise:.12,empOppBonus:.4,bizBonusCap:.1,socLoanDisc:.35,socShare:8,stableIncome:true};
const ABIL={
 // Estudiante: estudiar cuesta 25% menos. Piso: ningún conjunto de descuentos baja el costo de 40% del base.
 studyCost:(p,ev)=>R(30000*(1+ECON.studyCostStep*Math.max(0,p.edu-ROLES[p.role].edu))*Math.max(BAL.studyFloor,(1-(ev.study||0))*(p.role==='estudiante'?1-BAL.studyDisc:1))),
 // Profesional: sueldo estable. Los recortes de ingresos (eventos o rumores) no le afectan; las subidas sí.
 incomeMod:(p,m)=>p.role==='profesional'&&BAL.stableIncome?Math.max(0,m):m,
 // Endeudado: 50% menos de interés SOLO sobre la deuda inicial que aún no ha pagado y SOLO en las primeras 3 rondas.
 debtInterest:(r,p,rate)=>{const elig=r.round<=BAL.debtRounds?Math.min(p.debt,p.dI||0):0,full=R(p.debt*rate);return{i:R((p.debt-elig)*rate+elig*rate*(1-BAL.debtDisc)),saved:full-R((p.debt-elig)*rate+elig*rate*(1-BAL.debtDisc)),elig};},
 // Ahorrador: si sus ahorros cubren el imprevisto, paga 30% menos (máx. $25.000).
 emergency:(p,c0)=>{const d=p.role==='ahorrador'&&p.sav>=c0?Math.min(BAL.emgCap,R(c0*BAL.emgDisc)):0;return{cost:c0-d,disc:d};},
 // Emprendedor: sus negocios rinden +6 puntos (tope total +10 con otros efectos) pero con más variación (±12% en vez de ±8%).
 bizMods:(A,B,boost)=>{const e=A.role==='emprendedor'||B.role==='emprendedor';return{boost:Math.min(BAL.bizBonusCap,boost+(e?BAL.empBizBonus:0)),noise:e?BAL.empBizNoise:.08};},
 // Emprendedor: oportunidades comerciales pagan +0,4× el precio base (tope 2,4×).
 oppBonus:p=>p.role==='emprendedor'?BAL.empOppBonus:0,
 // Social: como PRESTATARIO paga 35% menos de interés (el prestamista ve la cifra final antes de aceptar).
 loanRepay:(b,amount,repay)=>b.role==='social'?amount+R((repay-amount)*(1-BAL.socLoanDisc)):repay,
 // Social: en negocios conjuntos su parte de ganancias es 8 puntos mayor frente a un socio que no es Social (visible antes de aceptar).
 shareEff:(A,B,share)=>A.role==='social'&&B.role!=='social'?Math.min(90,share+BAL.socShare):B.role==='social'&&A.role!=='social'?Math.max(10,share-BAL.socShare):share};
const ACTIONS={work:'Trabajar',study:'Estudiar',save:'Ahorrar',invest:'Invertir',pay:'Pagar deuda',spend:'Gastar (bienestar)',cashout:'Vender inversiones'};
const E=(cat,tone,ico,n,t,f,w=3)=>({cat,tone,ico,n,t,w,...f});
const CAT={neutral:'Noticias',infl:'Inflación',cost:'Costo de vida',pers:'Vida personal',job:'Empleo',edu:'Educación',biz:'Emprendimiento',corp:'Empresas',reg:'Regulación',up:'Mercado al alza',down:'Mercado a la baja',rec:'Recuperación'};
const EVENTS=[
E('neutral','n','🌤️','Mes tranquilo','Sin sobresaltos: nadie sufre emergencias.',{calm:1}),
E('neutral','n','📰','Titulares sin novedad','Una semana de noticias aburridas. El mercado se mueve poco.',{}),
E('infl','r','🛒','Alza de alimentos','Una mala cosecha encarece el supermercado.',{exp:.06}),
E('infl','r','🔥','Inflación al alza','Los precios suben en todo el país y el ahorro pierde rendimiento.',{exp:.10,sav:0}),
E('infl','g','🧊','Inflación a la baja','Los precios se enfrían y el costo de vida da un respiro.',{exp:-.05}),
E('cost','r','🚌','Alza del transporte','Suben los pasajes: trabajar sale más caro este mes.',{exp:.03,commute:.05}),
E('cost','r','🏠','Arriendos al alza','Propietarios reajustan los arriendos; pesa más a quienes viven mejor.',{exp:.05,expRole:{profesional:.03}}),
E('cost','g','⚡','Subsidio a la energía','El gobierno financia parte de las cuentas de luz.',{exp:-.06}),
E('cost','g','🎁','Bono estatal de invierno','Llega un bono para todas las familias.',{cash:30000}),
E('pers','r','🔧','Falla en el hogar','Se rompe la lavadora y hay que repararla.',{hit:[20000,40000]}),
E('pers','r','🤒','Gripe de temporada','Gastos médicos y días de reposo para todos.',{hit:[10000,25000],wb:-1}),
E('pers','g','🏖️','Fin de semana largo','Descansas más: trabajar rinde menos, pero te sientes mejor.',{work:-.2,wb:1}),
E('pers','n','🎂','Celebración familiar','Un cumpleaños cuesta, pero alegra el mes.',{exp:.04,wb:1}),
E('job','g','🏗️','Auge laboral','Sobran las ofertas de trabajo.',{work:.5}),
E('job','g','⏰','Horas extra disponibles','Las empresas piden refuerzos: pagan más, pero cansa.',{work:.3,wb:-.5}),
E('job','r','✂️','Recorte de jornada','Muchas empresas reducen horas y sueldos.',{inc:-.08}),
E('job','g','📋','Alza del sueldo mínimo','Suben los sueldos, y con ellos algunos precios.',{inc:.05,exp:.02}),
E('job','g','🧑‍💻','Demanda de profesionales','Faltan personas calificadas y los sueldos suben.',{incRole:{profesional:.15,estudiante:.05}}),
E('edu','g','🎓','Becas abiertas','Se abren becas: estudiar sale a mitad de precio.',{study:.5}),
E('edu','g','💻','Cursos online gratuitos','Una plataforma regala cupos: estudiar cuesta menos.',{study:.7}),
E('edu','r','🏫','Aranceles al alza','Las instituciones suben sus precios.',{study:-.3}),
E('biz','g','🧑‍💼','Feria de emprendedores','Mucha gente nueva compra: al emprendedor le va mejor.',{workRole:{emprendedor:.5},work:.1}),
E('biz','g','💡','Subsidio a emprendedores','Un fondo público apoya a los pequeños negocios.',{cashRole:{emprendedor:60000}}),
E('biz','r','📑','Burocracia pesada','Nuevos trámites complican a los negocios propios.',{workRole:{emprendedor:-.3}}),
E('corp','g','🏢','Resultados empresariales sólidos','Las grandes empresas reportan buenas ganancias.',{mkt:.08}),
E('corp','r','🕵️','Escándalo corporativo','Se destapa un fraude en una gran empresa y la bolsa se resiente.',{mkt:-.06}),
E('corp','g','🤝','Fusión de empresas','Dos gigantes se unen y las acciones suben.',{mkt:.05}),
E('reg','n','🏛️','Reforma de pensiones','Se premia el ahorro, pero suben ciertos costos.',{sav:.02,exp:.02}),
E('reg','g','⚖️','Tope a intereses','La ley limita lo que cobran por deudas.',{debt:.02}),
E('reg','n','🏦','Alza de tasas','El banco sube tasas: ahorrar rinde más, deber cuesta más.',{debt:.06,sav:.02}),
E('up','g','🐂','Mercado optimista','Los inversionistas confían y los precios suben.',{mkt:.12}),
E('up','g','📊','Pequeña alza bursátil','Una leve alza trae algo de ganancia.',{mkt:.04}),
E('up','g','🚀','Oportunidad de inversión','Un sector en crecimiento premia a quienes invierten.',{mkt:.09}),
E('down','r','🌧️','Pequeña corrección','Los precios bajan un poco tras semanas de subida.',{mkt:-.05}),
E('down','r','🐻','Caída moderada','Nerviosismo en los mercados: las inversiones pierden valor.',{mkt:-.10},1.5),
E('down','r','💥','Crisis de mercado','Pánico en las bolsas. Evento excepcional: las inversiones se desploman.',{mkt:-.22,crash:1},.8),
E('rec','g','🌱','Recuperación económica','Tras la crisis, la economía se reactiva.',{mkt:.10,inc:.03,needCrash:1}),
E('rec','g','🔄','Rebote del mercado','Los inversionistas vuelven a comprar y recuperan terreno.',{mkt:.14,needCrash:1})
];EVENTS.forEach((e,i)=>e.id=i);
const pcs=v=>(v>0?'+':'')+Math.round(v*100)+'%',rn=k=>ROLES[k].n.replace(/^El /,'');
function effs(e){const o=[],A=(t,s)=>o.push({t,s});
 if(e.exp)A(`Gastos ${pcs(e.exp)} (todos)`,-Math.sign(e.exp));for(const k in e.expRole||{})A(`Gastos ${pcs(e.expRole[k])} (${rn(k)})`,-Math.sign(e.expRole[k]));
 if(e.inc)A(`Ingresos ${pcs(e.inc)} (todos)`,Math.sign(e.inc));for(const k in e.incRole||{})A(`Ingresos ${pcs(e.incRole[k])} (${rn(k)})`,Math.sign(e.incRole[k]));
 if(e.work)A(`Trabajar rinde ${pcs(e.work)}`,Math.sign(e.work));for(const k in e.workRole||{})A(`Trabajar rinde ${pcs(e.workRole[k])} (${rn(k)})`,Math.sign(e.workRole[k]));
 if(e.commute)A(`Quien trabaja paga +${Math.round(e.commute*100)}% de sus gastos en pasajes`,-1);
 if(e.study)A(`Estudiar cuesta ${pcs(-e.study)}`,Math.sign(e.study));
 if(e.cash)A(`+$${e.cash.toLocaleString('es-CL')} en efectivo (todos)`,1);for(const k in e.cashRole||{})A(`+$${e.cashRole[k].toLocaleString('es-CL')} en efectivo (${rn(k)})`,1);
 if(e.hit)A(`Imprevisto: pierdes $${e.hit[0].toLocaleString('es-CL')}–$${e.hit[1].toLocaleString('es-CL')}`,-1);
 if(e.wb)A(`Bienestar ${e.wb>0?'+':''}${e.wb}`,Math.sign(e.wb));
 if(e.sav!==undefined)A(`Interés de ahorros ${(e.sav*100).toFixed(1)}% (normal 1%)`,Math.sign(e.sav-.01));
 if(e.debt!==undefined)A(`Interés de deuda ${(e.debt*100).toFixed(0)}% (normal 4%)`,-Math.sign(e.debt-.04));
 if(e.mkt!==undefined)A(`Inversiones ${pcs(e.mkt)} (±6% según tu suerte)`,Math.sign(e.mkt));else A('Inversiones: variación leve (−3% a +9%)',0);
 if(e.calm)A('Sin emergencias este mes',1);return o;}
const evView=e=>e&&{n:e.n,t:e.t,cat:e.cat,tone:e.tone,ico:e.ico,effs:effs(e),catName:CAT[e.cat]};
function pickEvent(r){const last=r.used.slice(-3);let pool=EVENTS.filter(e=>!last.includes(e.id)&&(!e.crash||(r.round>=3&&!r.crashes))&&(!e.needCrash||(r.crashes>0&&r.recov<2)));
 const lc=r.event&&r.event.cat,alt=pool.filter(e=>e.cat!==lc);if(alt.length)pool=alt;
 let t=pool.reduce((a,e)=>a+e.w,0)*Math.random();for(const e of pool){t-=e.w;if(t<=0)return e;}return pool[0];}
const GOALS={
 debtfree:{t:'Eliminar toda la deuda',ok:p=>p.debt===0},
 reserve:{t:'Terminar con ahorros ≥ $400.000',ok:p=>p.sav>=400000},
 wealth:{t:'Aumentar tu patrimonio en 40%',ok:p=>nw(p)>=p.nw0*1.4},
 contracts:{t:'Cumplir al menos 2 contratos',ok:p=>p.done>=2},
 edu:{t:'Llegar a nivel de educación 5',ok:p=>p.edu>=5},
 stable:{t:'Bienestar ≥ 6 y deuda < $100.000',ok:p=>p.wb>=6&&p.debt<100000},
 invest:{t:'Cerrar con ganancia total en inversiones',ok:p=>p.invGain>0}};
const GOAL_BY_ROLE={estudiante:['edu','reserve','stable'],profesional:['wealth','reserve','invest'],endeudado:['debtfree','stable'],ahorrador:['reserve','invest','contracts'],emprendedor:['invest','wealth','contracts'],social:['contracts','wealth','stable']};
const GPROG={debtfree:p=>p.debt0?1-p.debt/p.debt0:1,reserve:p=>p.sav/400000,wealth:p=>(nw(p)-p.nw0)/(p.nw0*.4),contracts:p=>p.done/2,edu:p=>p.edu/5,stable:p=>(p.wb>=6?.5:p.wb/12)+(p.debt<100000?.5:Math.max(0,.5-(p.debt-100000)/400000)),invest:p=>p.invGain>0?1:Math.max(0,.4+p.invGain/100000)};
const nw=p=>p.cash+p.sav+p.inv-p.debt;
const rooms={};
function newRoom(){let c;do c=Array.from({length:4},()=>'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random()*24)]).join('');while(rooms[c]);
 return rooms[c]={code:c,players:{},order:[],phase:'lobby',round:0,deadline:0,negs:{},offers:{},contracts:{},log:[],event:null,hostId:null,reveal:{},used:[],crashes:0,recov:0,comms:{},certs:{},facts:{},rules:{},usedF:[],revCount:{},opps:[],rumors:{},bizs:{},pacts:{},seq:0,cfg:{rounds:CFG.rounds,negSec:CFG.negSec,actSec:FAST?5:CFG.actSec},results:null,m:0};}
function addPlayer(r,name){const id=uid();const p={id,token:uid(),name:String(name||'Jugador').slice(0,14),ws:null,mask:r.order.length%6,locked:false,action:null};r.players[id]=p;r.order.push(id);if(!r.hostId)r.hostId=id;return p;}
const plist=r=>r.order.map(i=>r.players[i]);
function startGame(r){ plist(r).forEach(p=>{const k=p.pick&&ROLES[p.pick]?p.pick:pick(Object.keys(ROLES)),b=ROLES[k];Object.assign(p,{role:k,cash:b.cash,sav:b.sav,inv:0,debt:b.debt,inc:b.inc,exp:b.exp,edu:b.edu,wb:5,rep:5,done:0,defaults:0,invGain:0,notes:[],lines:[],rumor:null,rumorId:null,st:stat0(),hist:[],repKeys:{},repGain:0,heard:[],rlog:[],fr:[],flog:[],news:[],okRound:false,certN:0,excuse:false,exec:null,pendOpp:null,goal:pick(GOAL_BY_ROLE[k]),action:null,locked:false});p.hit={};p.used={};p.nw0=nw(p);p.debt0=p.debt;p.dI=p.role==='endeudado'?p.debt:0;p.repUp=0;});
 nextRound(r);}
function nextRound(r){r.round++;if(r.round>r.cfg.rounds)return finish(r);
 r.event=pickEvent(r);r.used.push(r.event.id);if(r.event.crash)r.crashes++;if(r.event.needCrash)r.recov++;r.m=r.event.mkt!==undefined?r.event.mkt:rnd(ECON.mktLo,ECON.mktHi);r.reveal={};
 for(const o of Object.values(r.offers))if(o.status==='pending')o.status='withdrawn';
 for(const n of Object.values(r.negs))n.status='closed';
 const ps=plist(r);r.emerg=r.event.calm?null:pick(ps).id;r.opps=[];if(r.round>=2&&r.round%2===0&&r.round<r.cfg.rounds)newOpp(r);
 ps.forEach(p=>{p.action=null;p.locked=false;p.lines=[];p.rumor=null;p.rumorId=null;p.excuse=false;p.exec=null;p.certN=0;p.news=[];p.okRound=false;if(Math.random()<.35){const up=r.m>=0,t=Math.random()<.7,sy=(t?up:!up)?'up':'down';p.rumor=sy==='up'?'Fuente anónima: «el mercado se moverá al alza este mes».':'Fuente anónima: «el mercado se moverá a la baja este mes».';const rid=uid();r.rumors[rid]={id:rid,owner:p.id,says:sy,round:r.round,sold:0};p.rumorId=rid;}});
 startFacts(r);emitFacts(r);r.phase='neg';r.deadline=Date.now()+r.cfg.negSec*1000;r.log.push({r:r.round,x:`Ronda ${r.round}: ${r.event.ico} ${r.event.n}. ${effs(r.event).map(x=>x.t).join('; ')}.`});}
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function takeFrom(p,amt){let rest=amt;const c=Math.min(p.cash,rest);p.cash-=c;rest-=c;const s=Math.min(p.sav,rest);p.sav-=s;rest-=s;if(rest>0)p.debt+=rest;return {debt:rest};}
function resolve(r){const fx=resolveFx(r),ev=mergeFx(r.event,fx);r.curFx=fx;
 for(const p of plist(r)){let a=p.action;if(!ACTIONS[a]||!p.ws&&!a)a='work';if(!p.action)p.notes.push(`Ronda ${r.round}: no elegiste acción y se aplicó «Trabajar» por defecto.`);
  const L=p.lines;let cost;p.excuse=false;
  if(a==='study'){cost=ABIL.studyCost(p,ev);if(p.cash<cost){L.push('No tenías efectivo para estudiar: trabajaste en su lugar.');a='work';p.excuse=true;}
   else{p.cash-=cost;const lv=Math.max(0,p.edu-ROLES[p.role].edu),gn=Math.max(ECON.studyMin,ECON.studyGain-ECON.studyStep*lv);p.edu++;p.inc=R(p.inc*(1+gn));L.push(`Estudiaste (−$${cost}). Educación ${p.edu}; tu ingreso subió ${(gn*100).toFixed(1).replace(/\.0$/,'')}%.`);p.notes.push('Invertir en educación cuesta hoy pero sube tu ingreso futuro (costo de oportunidad).');}}
  if(a==='work'){let b=p.inc*ECON.work*Math.max(0,1+(ev.work||0)+((ev.workRole||{})[p.role]||0));b=R(b);p.cash+=b;p.wb=clamp(p.wb-.5,0,10);L.push(`Trabajaste: ${b>=0?'+':''}$${b} extra.`);if(ev.commute){const c=R(p.exp*ev.commute);takeFrom(p,c);L.push(`Pasajes extra: −$${c}.`);}}
  if(a==='save'){const x=Math.floor(p.cash*.3);if(x<=0)p.excuse=true;p.cash-=x;p.sav+=x;L.push(`Ahorraste $${x} (rinde 1% por ronda).`);}
  if(a==='invest'){const x=Math.floor(p.cash*ECON.invShare);if(x<=0)p.excuse=true;p.cash-=x;p.inv+=x;L.push(`Invertiste $${x}. Puede subir o bajar.`);}
  if(a==='pay'){const x=Math.min(p.debt,Math.floor(p.cash*.5));if(x<=0)p.excuse=true;p.cash-=x;p.debt-=x;p.dI=Math.min(p.dI||0,p.debt);L.push(`Pagaste $${x} de deuda.`);}
  if(a==='spend'){if(p.cash>=25000){p.cash-=25000;p.wb=clamp(p.wb+2,0,10);L.push('Gastaste $25000 en bienestar (+2).');}else{L.push('No te alcanzó el efectivo para gastar.');p.excuse=true;}}
  if(a==='cashout'){if(p.inv<=0)p.excuse=true;L.push(`Vendiste inversiones: +$${R(p.inv)}.`);p.cash+=p.inv;p.inv=0;}
  p.exec=a;r.reveal[p.id]=ACTIONS[a];
  const ii=R(p.inc*(1+ABIL.incomeMod(p,(ev.inc||0)+((ev.incRole||{})[p.role]||0))));p.cash+=ii;const e=R(p.exp*(1+(ev.exp||0)+((ev.expRole||{})[p.role]||0)));p.cash-=e;L.push(`Ingreso +$${ii}, gastos −$${e}.`);
  if(p.cash<0){p.debt+=-p.cash;L.push(`Te faltó liquidez: $${-p.cash} pasaron a deuda con el banco.`);p.notes.push('Gastar más de lo que tienes en efectivo te endeuda: liquidez ≠ patrimonio.');p.cash=0;}
  {const gr=(ev.cash||0)+((ev.cashRole||{})[p.role]||0);if(gr){p.cash+=gr;L.push(`Efecto del evento: +$${gr}.`);}if(ev.hit){const c=R(rnd(ev.hit[0],ev.hit[1]));takeFrom(p,c);L.push(`Imprevisto del evento: −$${c}.`);}if(ev.wb)p.wb=clamp(p.wb+ev.wb,0,10);}
  if(p.inv>0){const ret=r.m+((ev.mktRole||{})[p.role]||0)+(ev.rmkt||0)+rnd(-.06,.06),g=R(p.inv*ret);p.inv+=g;p.invGain+=g;L.push(`Inversiones: ${g>=0?'+':''}$${g} (${(ret*100).toFixed(1)}%).`);if(g<0)p.notes.push('Toda inversión tiene riesgo: puede perder valor.');}
  p.sav=R(p.sav*(1+(ev.sav!==undefined?ev.sav:.01)));if(p.pendOpp){const g=R(p.pendOpp.base*Math.min(2.4,rnd(.7,2.2)+ABIL.oppBonus(p)));p.cash+=g;L.push(`Resultado de «${p.pendOpp.n}»: +$${g} (costó $${p.pendOpp.paid}).`);if(g>p.pendOpp.paid)hitoMark(p,'neg','opp:'+p.pendOpp.n+':'+r.round,`Oportunidad comercial «${p.pendOpp.n}»: ganó $${g-p.pendOpp.paid}`);p.pendOpp=null;}
  if(p.id===r.emerg){const c0=R(rnd(50000,90000)),em=ABIL.emergency(p,c0),c=em.cost,cov=p.cash+p.sav>=c,hadSav=p.sav>=c0;takeFrom(p,c);L.push(`¡Emergencia! −$${c}${em.disc?` (tu fondo de emergencia te ahorró $${em.disc})`:''}${cov?'':' (no alcanzó y se convirtió en deuda)'}.`);
   if(!hadSav)p.wb=clamp(p.wb-1.5,0,10);p.notes.push(cov?'Tu fondo de emergencia absorbió un imprevisto sin endeudarte.':'Sin fondo de emergencia, un imprevisto terminó en deuda.');}}
 for(const c of Object.values(r.contracts)){if(c.status!=='active'||c.dueRound!==r.round)continue;const b=r.players[c.borrower],l=r.players[c.lender];
  const pay=Math.min(c.repay,b.cash+b.sav);const f=takeFrom(b,pay);b.debt-=f.debt;l.cash+=pay; // takeFrom no genera deuda aquí (pay≤liquidez)
  if(pay>=c.repay){c.status='done';b.done++;l.done++;b.st.loanOk++;b.okRound=true;hst(r,b,'Pagó un préstamo a '+l.name);hst(r,l,'Cobró un préstamo de '+b.name);if(c.amount>=HIT.loanMin){hitoMark(b,'acu','loan:'+c.id,`Pagó por completo un préstamo de $${c.amount} a ${l.name}`);hitoMark(l,'acu','loan:'+c.id,`Cobró por completo un préstamo de $${c.amount} a ${b.name}`);}if(c.amount>=50000&&b.repUp<3){b.rep=clamp(b.rep+1,0,10);b.repUp++;}if(c.amount>=50000&&l.repUp<3){l.rep=clamp(l.rep+.5,0,10);l.repUp++;}b.lines.push(`Pagaste el préstamo a ${l.name}: −$${c.repay}.`);l.lines.push(`${b.name} te pagó $${c.repay}.`);}
  else{c.status='default';const miss=c.repay-pay;b.defaults++;b.st.loanLate++;hst(r,b,'No pagó a tiempo un préstamo de '+l.name);b.rep=clamp(b.rep-2,0,10);b.debt+=R(miss*1.1);l.rep=clamp(l.rep+0,0,10);b.lines.push(`Incumpliste con ${l.name}: pagaste $${pay} de $${c.repay}. Reputación −2 y el saldo pasó a deuda con 10% de recargo.`);l.lines.push(`${b.name} incumplió: recibiste $${pay} de $${c.repay}.`);b.notes.push('Incumplir un contrato cuesta dinero y reputación, y cierra futuras puertas.');l.notes.push('Prestar tiene riesgo: evalúa la reputación antes de confiar.');}}
 settlePacts(r);settleBiz(r);settleRumors(r);settleFacts(r);
 for(const p of plist(r)){if(p.debt>0){const di=ABIL.debtInterest(r,p,ev.debt!==undefined?ev.debt:.04),i=di.i;p.debt+=i;p.lines.push(`Interés de deuda: +$${i}.${di.saved>0?` (descuento del Endeudado: ahorraste $${di.saved} sobre tu deuda inicial; vale hasta la ronda ${BAL.debtRounds})`:''}`);}}
 r.log.push({r:r.round,x:'Acciones reveladas: '+plist(r).map(p=>`${p.name}: ${r.reveal[p.id]}`).join(' · ')});
 r.phase='res';r.deadline=Date.now()+CFG.resSec*1000;}
function score(p){const b=[];const add=(k,v)=>b.push({k,v:Math.round(v*10)/10});
 add('Patrimonio neto (÷10.000; la deuda ya está restada)',nw(p)/10000);
 add('Fondo de emergencia (liquidez ≥ 3 meses de gasto)',p.cash+p.sav>=p.exp*3?8:0);add('Educación (×4)',p.edu*4);add('Bienestar (×2)',p.wb*2);add('Reputación contractual (×3)',p.rep*3);
 const g=GOALS[p.goal].ok(p);add('Objetivo secreto: '+GOALS[p.goal].t,g?15:0);return {b,total:Math.round(b.reduce((s,x)=>s+x.v,0)*10)/10,goalOk:g};}
// ===== NUEVAS MECÁNICAS: rumores, certificados, reputación, negocios, pactos, subastas =====
const THR=[50000,100000,200000,300000,500000],FEE=5000,CONC={cash:'efectivo disponible',sav:'ahorros',nw:'patrimonio neto'};
const cval=(p,c)=>c==='cash'?p.cash:c==='sav'?p.sav:nw(p);
const stat0=()=>({loanOk:0,loanLate:0,bizOk:0,bizFail:0,pactOk:0,pactBreak:0,rTrue:0,rFalse:0,rImp:0,lies:0,certs:0,auc:0});
const hst=(r,p,t)=>{p.hist.push({r:r.round,t});if(p.hist.length>14)p.hist.shift();};
// la reputación solo sube con algo en juego: tope total de 5 puntos y una vez por contraparte y tipo de acuerdo
function repAdd(p,d,key,who){if(d>0){const k=key+':'+who;if(p.repKeys[k]||p.repGain>=5)return;p.repKeys[k]=1;p.repGain+=d;}p.rep=clamp(p.rep+d,0,10);}
const certStatus=(r,c)=>c.round!==r.round?'vencido':cval(r.players[c.owner],c.concept)<c.thr?'invalidado':'vigente';
const lockedOf=(r,p)=>r.opps.reduce((s,o)=>s+(o.status==='open'&&o.bids[p.id]?o.bids[p.id].amt:0),0)+Object.values(r.bizs).reduce((s,z)=>s+(z.status==='active'?(z.a===p.id?z.capA:z.b===p.id?z.capB:0):0),0)+Object.values(r.pacts).reduce((s,z)=>s+(z.status==='active'&&z.a===p.id?z.escrow:0),0);
const OPPS=[
{k:'inv',ico:'📉',n:'Inversión con descuento',d:'Un fondo liquida participaciones con 33% de descuento.',base:60000,val:90000,risk:'Suma $90.000 a tus inversiones: puede subir o bajar con el mercado.',fav:['profesional','ahorrador']},
{k:'beca',ico:'🎓',n:'Beca educativa limitada',d:'Un cupo único de formación avanzada.',base:30000,val:0,risk:'Educación +2 niveles e ingreso +8% para siempre.',fav:['estudiante','endeudado']},
{k:'cont',ico:'📑',n:'Contrato laboral especial',d:'Un cliente ofrece un contrato estable.',base:50000,val:0,risk:'Tu ingreso mensual sube 12% el resto de la partida.',fav:['profesional','social']},
{k:'com',ico:'🏪',n:'Oportunidad comercial',d:'Un local con alta demanda busca socio operador.',base:40000,val:0,risk:'Paga entre 0,7× y 2,2× el precio base al cerrar la ronda: puede dar menos de lo que costó.',fav:['emprendedor']},
{k:'act',ico:'💎',n:'Activo infravalorado',d:'Un activo cotiza muy por debajo de su valor.',base:50000,val:75000,risk:'Suma $75.000 a tus inversiones; su valor sigue al mercado.',fav:['ahorrador','social']},
{k:'cur',ico:'📚',n:'Curso intensivo',d:'Un programa corto con certificación.',base:20000,val:0,risk:'Educación +1 y bienestar +2.',fav:['estudiante','social']}];
function newOpp(r){const u=r.oppUsed||(r.oppUsed=[]);let pool=OPPS.filter(o=>!u.includes(o.k));if(!pool.length)pool=OPPS;const o=pick(pool);u.push(o.k);r.opps.push({id:uid(),...o,status:'open',bids:{}});}
// Subasta de ofertas secretas, primer precio. Lo ofertado queda reservado; gana la mayor oferta ≥ base; empate: quien ofertó primero.
function closeAuction(r){for(const o of r.opps){if(o.status!=='open')continue;const bs=Object.entries(o.bids).map(([id,b])=>({id,...b}));
 for(const b of bs)r.players[b.id].cash+=b.amt;
 o.status='closed';const ok=bs.filter(b=>b.amt>=o.base).sort((a,b)=>b.amt-a.amt||a.t-b.t);
 if(!ok.length){o.res='sin adjudicar';for(const b of bs)r.players[b.id].lines.push(`Subasta «${o.n}»: nadie alcanzó el precio base; se devolvió tu oferta.`);continue;}
 const w=ok[0],p=r.players[w.id];if(p.cash<w.amt){o.res='sin adjudicar';continue;}
 p.cash-=w.amt;o.winner=w.id;o.price=w.amt;o.res='adjudicada';p.st.auc++;const L=p.lines;
 if(o.k==='inv'||o.k==='act'){p.inv+=o.val;L.push(`Ganaste «${o.n}» por $${w.amt}: +$${o.val} a tus inversiones.`);}
 else if(o.k==='beca'){p.edu+=2;p.inc=R(p.inc*1.08);L.push(`Ganaste «${o.n}» por $${w.amt}: educación +2 e ingreso +8%.`);}
 else if(o.k==='cont'){p.inc=R(p.inc*1.12);L.push(`Ganaste «${o.n}» por $${w.amt}: ingreso +12%.`);}
 else if(o.k==='cur'){p.edu++;p.wb=clamp(p.wb+2,0,10);L.push(`Ganaste «${o.n}» por $${w.amt}: educación +1 y bienestar +2.`);}
 else{p.pendOpp={base:o.base,n:o.n,paid:w.amt};L.push(`Ganaste «${o.n}» por $${w.amt}: su resultado se conocerá al cerrar la ronda.`);}
 hst(r,p,`Ganó la subasta «${o.n}»`);
 for(const b of bs)if(b.id!==w.id)r.players[b.id].lines.push(`Perdiste la subasta «${o.n}»; se devolvió tu oferta.`);}}
function payFine(p,q,fine){const a=Math.min(fine,Math.max(0,p.cash)+p.sav),c=Math.min(Math.max(0,p.cash),a);p.cash-=c;p.sav-=a-c;q.cash+=a;return a;} // nunca genera deuda
// ok = SIN SANCIÓN (cumplió, o no pudo ejecutar por falta de recursos). fu = CUMPLIÓ DE VERDAD (hizo la acción pactada): solo fu cuenta como acuerdo cumplido (estadísticas, reputación e hito).
function settlePacts(r){for(const z of Object.values(r.pacts)){if(z.status!=='active')continue;const A=r.players[z.a],B=r.players[z.b],ok=(p,q)=>p.exec===q||p.excuse,fu=(p,q)=>p.exec===q,oA=ok(A,z.reqA),oB=ok(B,z.reqB),nm=k=>ACTIONS[k];z.status='done';
 const good=(p,q,rq)=>{if(!fu(p,rq)){hst(r,p,`Pacto con ${q.name}: no pudiste ejecutar lo pactado por falta de recursos (sin sanción, pero no cuenta como cumplido)`);return;}p.st.pactOk++;p.okRound=true;if(z.fine+z.reward>=HIT.pactMin){repAdd(p,.5,'pact',q.id);hitoMark(p,'acu','pact:'+z.id,'Cumplió un pacto con '+q.name);}hst(r,p,`Cumplió un pacto con ${q.name}`);};
 const bad=(p,q)=>{p.st.pactBreak++;p.rep=clamp(p.rep-1.5,0,10);hst(r,p,`Incumplió un pacto con ${q.name}`);z.status='breached';};
 const why=(p,q)=>p.excuse&&p.exec!==q?' (no pudo ejecutarse por falta de recursos: sin sanción, pero no cuenta como cumplido)':'';
 if(oA&&oB){good(A,B,z.reqA);good(B,A,z.reqB);A.lines.push(`Pacto con ${B.name}: ${fu(A,z.reqA)&&fu(B,z.reqB)?'ambos cumplieron.':'sin sanciones, pero no todo lo pactado se ejecutó.'}${why(A,z.reqA)}`);B.lines.push(`Pacto con ${A.name}: ${fu(A,z.reqA)&&fu(B,z.reqB)?'ambos cumplieron.':'sin sanciones, pero no todo lo pactado se ejecutó.'}${why(B,z.reqB)}`);}
 else if(!oA&&oB){const f=payFine(A,B,z.fine);bad(A,B);good(B,A,z.reqB);A.lines.push(`Incumpliste el pacto con ${B.name}: debías «${nm(z.reqA)}» y hiciste «${nm(A.exec)}». Multa pagada: $${f}. Reputación −1,5.`);B.lines.push(`${A.name} incumplió el pacto: recibes $${f} de multa.`);}
 else if(oA&&!oB){const f=payFine(B,A,z.fine);bad(B,A);good(A,B,z.reqA);B.lines.push(`Incumpliste el pacto con ${A.name}: debías «${nm(z.reqB)}» y hiciste «${nm(B.exec)}». Multa pagada: $${f}. Reputación −1,5.`);A.lines.push(`${B.name} incumplió el pacto: recibes $${f} de multa.`);}
 else{bad(A,B);bad(B,A);A.lines.push(`Pacto con ${B.name}: ambos incumplieron; las multas se anulan entre sí.`);B.lines.push(`Pacto con ${A.name}: ambos incumplieron; las multas se anulan entre sí.`);}
 if(z.escrow){if(fu(B,z.reqB)){B.cash+=z.escrow;B.lines.push(`Recibes la recompensa pactada: $${z.escrow}.`);A.lines.push(`Pagaste la recompensa pactada: $${z.escrow}.`);}else{A.cash+=z.escrow;A.lines.push(oB?`${B.name} no pudo ejecutar lo pactado por falta de recursos (sin multa): se te devolvió la recompensa en custodia ($${z.escrow}).`:`${B.name} no cumplió: se te devolvió la recompensa en custodia ($${z.escrow}).`);if(oB)B.lines.push(`No ejecutaste lo pactado por falta de recursos: no hay multa, pero tampoco recibes la recompensa ($${z.escrow}).`);}z.escrow=0;}
 if(r.offers[z.offer])r.offers[z.offer].res=z.status==='done'?'completed':'breached';}}
// ok = SIN SANCIÓN (cumplió, o no pudo por falta de recursos): rige multas, compensaciones y reparto. fu = CUMPLIÓ DE VERDAD: solo fu cuenta para estadísticas, reputación y hitos.
function settleBiz(r){for(const z of Object.values(r.bizs)){if(z.status!=='active')continue;const A=r.players[z.a],B=r.players[z.b],ok=(p,q)=>!q||p.exec===q||p.excuse,fu=(p,q)=>!q||p.exec===q,oA=ok(A,z.reqA),oB=ok(B,z.reqB),fA=fu(A,z.reqA),fB=fu(B,z.reqB),cap=z.capA+z.capB;
 const bm=ABIL.bizMods(A,B,r.bizBoost||0),perf=bm.boost+r.m*1.4+((oA?1:0)+(oB?1:0))*ECON.bizBase+rnd(-bm.noise,bm.noise),profit=R(cap*perf);let ga,gb;
 if(profit>=0){ga=R(profit*z.share/100);gb=profit-ga;if(!oA&&oB){gb+=ga;ga=0;}else if(!oB&&oA){ga+=gb;gb=0;}}else{ga=R(profit*z.capA/cap);gb=profit-ga;}
 let pen=0;if(!oA&&oB){pen=R(z.capA*.2);ga-=pen;gb+=pen;}else if(!oB&&oA){pen=R(z.capB*.2);gb-=pen;ga+=pen;}
 const rA=Math.max(0,z.capA+ga),rB=Math.max(0,z.capB+gb);A.cash+=rA;B.cash+=rB;z.status=oA&&oB?'done':(!oA&&!oB?'done':'breached');
 const pc=(profit/cap*100).toFixed(1),why=`rendimiento ${profit>=0?'+':''}${pc}% (mercado ${(r.m*100).toFixed(0)}%, ${(oA?1:0)+(oB?1:0)}/2 cumplieron lo pactado)`;
 for(const [p,q,rr,cp,okp,oko,rq,fp] of [[A,B,rA,z.capA,oA,oB,z.reqA,fA],[B,A,rB,z.capB,oB,oA,z.reqB,fB]]){
  p.lines.push(`Negocio con ${q.name}: ${why}. Aportaste $${cp} y recibes $${rr}.${!okp&&oko?` Incumpliste «${ACTIONS[rq]}»: pierdes tu parte de ganancias y pagas 20% de tu capital.`:''}${okp&&!oko?` ${q.name} incumplió: recibes su parte y una compensación.`:''}${okp&&!fp?` No pudiste ejecutar «${ACTIONS[rq]}» por falta de recursos: no hay sanción, pero tampoco cuenta como acuerdo cumplido.`:''}`);
  if(okp&&!fp)hst(r,p,`Negocio con ${q.name}: no pudiste ejecutar lo pactado por falta de recursos (sin sanción, no cuenta como cumplido)`);else if(okp){p.st.bizOk++;p.okRound=true;{const net=rr-cp;if(net>0){if(!p.hit.neg)hitoMark(p,'neg','biz:'+z.id,`Negocio con ${q.name}: ganó $${net}`);else hitoMark(p,'acu','biz:'+z.id,`Negocio con ${q.name} completado con ganancia`);}}if(z.capA>=40000&&z.capB>=40000&&!(rq&&p.excuse&&p.exec!==rq))repAdd(p,1,'biz',q.id);hst(r,p,`Negocio con ${q.name}: ${profit>=0?'ganancia':'pérdida'} ${pc}%`);}else{p.st.bizFail++;p.rep=clamp(p.rep-1.5,0,10);hst(r,p,`Incumplió un negocio con ${q.name}`);}}
 if(r.offers[z.offer])r.offers[z.offer].res=z.status==='done'?'completed':'breached';}}
function settleRumors(r){const act=r.m>.02?'up':r.m<-.02?'down':'flat',TX={up:'sube',down:'baja'};
 for(const o of Object.values(r.rumors)){if(o.round!==r.round||o.fid)continue;const p=r.players[o.owner];if(p)p.lines.push(`Tu rumor privado decía que el mercado ${TX[o.says]}: resultó ${act==='flat'?'impreciso (el mercado casi no se movió)':o.says===act?'verdadero':'falso'}.`);}
 for(const c of Object.values(r.comms)){if(c.round!==r.round||c.verdict||c.fid)continue;const S=r.players[c.seller],Bu=r.players[c.buyer],v=act==='flat'?'impreciso':c.claim===act?'verdadero':'falso',lie=c.claim!==c.known&&v==='falso';c.verdict=v;c.lie=lie;
  if(v==='verdadero')S.st.rTrue++;else if(v==='falso')S.st.rFalse++;else S.st.rImp++;
  const pc=`${r.m>0?'+':''}${(r.m*100).toFixed(0)}%`,base=`Rumor de ${S.name} a ${Bu.name}: afirmó que el mercado ${TX[c.claim]}; el mercado ${act==='flat'?'casi no se movió':TX[act]} (${pc}) → ${v}.`;
  S.lines.push(base+(lie?' Tu propia fuente decía lo contrario: engaño demostrado, reputación −2.':v==='falso'?' Fue información errónea de buena fe: sin sanción.':''));
  Bu.lines.push(base+(lie?' El vendedor tenía información contraria: engaño demostrado.':v==='falso'?' El vendedor transmitió lo que sabía.':''));
  const h=Bu.heard.find(x=>x.cid===c.id);if(h)h.verdict=v;
  const e={r:r.round,s:S.name,b:Bu.name,claim:c.claim,price:c.price,verdict:v,lie};S.rlog.push(e);Bu.rlog.push(e);
  if(lie){S.rep=clamp(S.rep-2,0,10);S.st.lies++;hst(r,S,`Engaño demostrado: rumor vendido a ${Bu.name}`);hst(r,Bu,`Detectó un engaño de ${S.name} en un rumor`);}
  else if(v==='verdadero'&&c.price>=10000){repAdd(S,.5,'rum',Bu.id);hst(r,S,`Vendió un rumor verdadero a ${Bu.name}`);}}}
function acceptDeal(r,me,o,ws){const e=t=>err(ws,t);if(r.phase!=='neg')return e('Solo en la fase de negociación.');const n=r.negs[o.neg];if(!n||n.status!=='open'||o.status!=='pending'||o.to!==me.id)return;const F=r.players[o.from],T=me;
 if(o.kind==='rumor'){if(T.cash<o.price)return e('No tienes efectivo para pagar este rumor.');if(r.offers[o.id].status!=='pending')return;
  o.status='accepted';T.cash-=o.price;F.cash+=o.price;const cid=uid();r.comms[cid]={id:cid,offer:o.id,rid:o.rid,fid:o.fid,seller:F.id,buyer:T.id,claim:o.claim,known:o.known,price:o.price,round:r.round,hops:o.hops};o.cid=cid;
  T.heard.push({cid,rid:o.rid,claim:o.claim,from:F.id,round:r.round,hops:o.hops+1,fid:o.fid});r.rumors[o.rid].sold++;
  T.lines.push(o.price?`Compraste un rumor a ${F.name} por $${o.price}.`:`${F.name} te compartió un rumor gratis.`);F.lines.push(o.price?`Vendiste un rumor a ${T.name} por $${o.price}.`:`Compartiste un rumor con ${T.name}.`);return;}
 if(F.rep<2||T.rep<2)return e('La reputación de un participante es demasiado baja para este acuerdo.');
 if(o.kind==='biz'){if(F.cash<o.capA)return e(`${F.name} no tiene el efectivo para su capital.`);if(T.cash<o.capB)return e('No tienes efectivo suficiente para tu capital (el dinero ya comprometido no cuenta).');
  F.cash-=o.capA;T.cash-=o.capB;const id=uid();r.bizs[id]={id,offer:o.id,a:F.id,b:T.id,capA:o.capA,capB:o.capB,share:ABIL.shareEff(F,T,o.share),reqA:o.reqA,reqB:o.reqB,status:'active',round:r.round};o.status='accepted';o.link=id;
  F.lines.push(`Negocio con ${T.name}: reservaste $${o.capA} hasta el cierre de la ronda.`);T.lines.push(`Negocio con ${F.name}: reservaste $${o.capB} hasta el cierre de la ronda.`);return;}
 if(o.kind==='pact'){const busy=p=>Object.values(r.pacts).some(z=>z.status==='active'&&(z.a===p.id||z.b===p.id));if(busy(F)||busy(T))return e('Alguno ya tiene un pacto activo esta ronda (solo hay una acción por ronda).');if(F.cash<o.reward)return e('El proponente no tiene efectivo para la recompensa.');
  F.cash-=o.reward;const id=uid();r.pacts[id]={id,offer:o.id,a:F.id,b:T.id,reqA:o.reqA,reqB:o.reqB,fine:o.fine,reward:o.reward,escrow:o.reward,status:'active'};o.status='accepted';o.link=id;
  F.lines.push(`Pacto con ${T.name} aceptado.`);T.lines.push(`Pacto con ${F.name} aceptado.`);}}
// ===== RUMORES v2: catálogo, verdad oculta, confirmación gradual, indicios y efectos reales =====
const RCAT={emp:'Empresas',eco:'Economía',inv:'Inversión',job:'Empleo',edu:'Educación',pro:'Problemas financieros',neg:'Negociación',vac:'Chisme',jug:'Sobre jugadores'};
const RUM=[ // [categoría, tono, rumor, confirmación, desmentido, efecto si es cierto, banderas: p=parcial o=desactualizado u=imposible de comprobar s=rige al inicio de la ronda]
['emp',1,'Aurum Corp contratará a 200 personas.','Aurum Corp abrió contrataciones masivas: trabajar rinde más.','Aurum Corp negó cualquier contratación.',{work:.15},'po'],
['emp',-1,'Una gran empresa anunciará despidos este mes.','Hubo despidos: los ingresos bajan un poco.','La empresa desmintió los despidos.',{inc:-.03},'po'],
['emp',1,'Nova será comprada por un fondo extranjero.','La compra se concretó y las acciones subieron.','La compra de Nova no se concretó.',{mkt:.04},'pu'],
['emp',-1,'Una cadena de tiendas cerrará sucursales.','Cerraron sucursales y la bolsa se resintió.','La cadena seguirá abierta.',{mkt:-.03},'p'],
['emp',1,'Un banco lanzará créditos baratos.','El banco bajó sus tasas: la deuda cuesta menos.','El banco no cambió sus tasas.',{debt:-.015},'po'],
['emp',-1,'El transporte público irá a huelga.','Hubo huelga: moverse cuesta más.','Se evitó la huelga.',{exp:.02},'pu'],
['emp',1,'Una startup local buscará inversionistas pequeños.','Llegó la oportunidad: hay una subasta nueva.','La startup no abrió su ronda.',{opp:'com'},'ps'],
['emp',1,'Una empresa de energía limpia firmará un gran contrato.','El contrato se firmó y el sector subió.','El contrato quedó en nada.',{mkt:.04},'po'],
['eco',1,'El gobierno entregará un bono a las familias.','Llegó el bono: todos reciben efectivo.','El bono no fue aprobado.',{cash:20000},'po'],
['eco',-1,'Subirá el precio de los alimentos.','Subieron los alimentos: los gastos aumentan.','Los precios se mantuvieron.',{exp:.04},'p'],
['eco',1,'Bajará el precio de la energía.','Bajó la energía: los gastos disminuyen.','El precio de la energía no cambió.',{exp:-.03},'po'],
['eco',0,'El banco central subirá las tasas.','Subieron las tasas: ahorrar rinde más y deber cuesta más.','Las tasas no se movieron.',{debt:.02,sav:.01},'po'],
['eco',1,'Se aprobará un tope a los intereses.','Rige un tope de interés para los préstamos entre jugadores.','El tope a los intereses fue rechazado.',{loanCap:1.3},'pus'],
['eco',1,'La inflación se enfriará pronto.','La inflación bajó: los gastos disminuyen.','La inflación siguió igual.',{exp:-.03},'ou'],
['inv',1,'Un sector tecnológico dará buenos resultados.','El sector tecnológico subió: las inversiones ganan.','Los resultados tecnológicos decepcionaron.',{mkt:.05},'po'],
['inv',1,'Un fondo ofrecerá participaciones con descuento.','El fondo abrió una subasta con descuento.','El fondo canceló su oferta.',{opp:'inv'},'ps'],
['inv',1,'Un activo infravalorado saldrá a subasta.','Salió un activo infravalorado a subasta.','El activo se vendió en privado.',{opp:'act'},'ps'],
['inv',-1,'Una empresa minera anunciará pérdidas.','La minera perdió dinero y la bolsa lo notó.','La minera presentó ganancias.',{mkt:-.03},'po'],
['inv',-1,'Hay señales de burbuja en un sector de moda.','El sector de moda se corrigió: las inversiones bajan.','El sector de moda siguió firme.',{mkt:-.04},'pu'],
['inv',0,'El mercado seguirá lateral, sin grandes cambios.','Efectivamente, el mercado se mantuvo tranquilo.','Hubo más movimiento del esperado.',{},'ou'],
['job',1,'Habrá horas extra bien pagadas.','Hay horas extra: trabajar rinde más.','Las horas extra no llegaron.',{work:.2},'po'],
['job',1,'Subirá el sueldo mínimo.','Subió el sueldo mínimo: los ingresos suben un poco.','El sueldo mínimo no cambió.',{inc:.03},'po'],
['job',1,'Se abrirán vacantes para profesionales.','Hay vacantes: los profesionales ganan más.','Las vacantes eran falsas.',{incRole:{profesional:.08}},'po'],
['job',-1,'Recortarán la jornada en empresas de servicios.','Se recortaron jornadas: los ingresos bajan.','No habrá recortes de jornada.',{inc:-.04},'p'],
['job',1,'Una feria laboral dará contratos a emprendedores.','La feria funcionó: los emprendedores ganan más al trabajar.','La feria se suspendió.',{workRole:{emprendedor:.3}},'pu'],
['edu',1,'Abrirán becas de estudio.','Se abrieron becas: estudiar cuesta menos.','Las becas se cancelaron.',{study:.4},'po'],
['edu',1,'Una plataforma regalará cursos en línea.','Hay cursos gratis: estudiar cuesta menos.','Los cursos gratuitos eran falsos.',{study:.5},'ou'],
['edu',-1,'Subirán los aranceles de las instituciones.','Subieron los aranceles: estudiar cuesta más.','Los aranceles no subieron.',{study:-.25},'p'],
['edu',1,'Un instituto abrirá un programa intensivo.','Se abrió el programa: hay una subasta nueva.','El programa se postergó.',{opp:'cur'},'ps'],
['edu',1,'Las certificaciones valdrán más en el mercado laboral.','Las certificaciones se valoran más: los estudiantes ganan más.','Nada cambió con las certificaciones.',{incRole:{estudiante:.05}},'pu'],
['pro',-1,'Habrá una ola de gastos médicos por una gripe.','La gripe golpeó: todos tuvieron un gasto médico.','La gripe fue una falsa alarma.',{hit:[10000,20000]},'p'],
['pro',-1,'Cobrarán una comisión nueva en las cuentas de ahorro.','Se cobró la comisión: los ahorros rinden menos.','No habrá comisión nueva.',{sav:-.01},'po'],
['pro',-1,'Los bancos endurecerán el crédito.','El crédito se endureció: los préstamos grandes exigen respaldo.','El crédito no cambió.',{certLoan:1},'pus'],
['pro',0,'Circula un fraude de inversión en redes sociales.','El fraude era real, pero no afectó a nadie del grupo.','Era una estafa inventada.',{},'u'],
['neg',1,'Se organizará una feria de negocios entre socios.','La feria ayudó: los negocios conjuntos rinden más.','La feria se canceló.',{biz:.03},'p'],
['neg',1,'Los certificados de fondos serán más baratos.','Los certificados cuestan menos esta ronda.','Los certificados siguen al mismo precio.',{certFee:2500},'pus'],
['neg',1,'Se premiará a quienes cumplan sus acuerdos.','Se premió a quienes cumplieron sus acuerdos con más reputación.','No hubo ningún premio.',{repBonus:1},'p'],
['vac',0,'Un famoso invirtió todo en criptomonedas.','El famoso sí invirtió, pero no pasó nada más.','El famoso lo negó.',{},'u'],
['vac',0,'Dicen que llegará una «gran noticia» que lo cambiará todo.','La gran noticia era menor de lo que decían.','No llegó ninguna gran noticia.',{},'u'],
['vac',0,'Un influencer asegura que ahorrar es de tontos.','El influencer lo dijo, pero no cambió nada.','El influencer lo desmintió.',{},''],
['vac',0,'Se filtró una lista de «las empresas más rentables».','La lista existe, aunque no cambió el mercado.','La lista era un montaje.',{},'ou'],
['vac',0,'Una empresa famosa cambió su logo.','Sí cambió su logo; sin consecuencias.','El logo sigue igual.',{},'']];
const DYN=[
{id:'deuda',p:'{T} arrastra deudas importantes.',n:'{T} no tiene deudas importantes.',f:(r,T)=>T.debt>=150000},
{id:'aho',p:'{T} guarda un colchón de ahorros grande.',n:'{T} casi no tiene ahorros.',f:(r,T)=>T.sav>=150000},
{id:'inv',p:'{T} tiene casi todo su dinero invertido.',n:'{T} invierte poco.',f:(r,T)=>T.inv>T.cash+T.sav},
{id:'efe',p:'{T} anda justo de efectivo.',n:'{T} tiene efectivo de sobra.',f:(r,T)=>T.cash<50000},
{id:'trab',p:'{T} piensa trabajar todo el mes.',n:'{T} no trabajará este mes.',f:(r,T)=>T.exec==='work',act:1},
{id:'estu',p:'{T} se matriculará en un curso.',n:'{T} no estudiará este mes.',f:(r,T)=>T.exec==='study',act:1},
{id:'prest',p:'{T} debe dinero a otros jugadores.',n:'{T} no le debe nada a nadie.',f:(r,T)=>Object.values(r.contracts).some(c=>c.borrower===T.id&&c.status==='active')},
{id:'tratos',p:'{T} ha cerrado muchos tratos.',n:'{T} apenas ha negociado.',f:(r,T)=>Object.values(r.offers).filter(o=>o.status==='accepted'&&[o.from,o.to,o.lender,o.borrower].includes(T.id)).length>=3},
{id:'lider',p:'{T} va liderando en patrimonio.',n:'{T} no va liderando.',f:(r,T)=>nw(T)>=Math.max(...plist(r).map(nw))},
{id:'mixto',p:'{T} tiene ahorros y deudas a la vez.',n:'No es cierto que {T} tenga ahorros y deudas a la vez.',cmp:1,f:(r,T)=>(T.sav>=100000?1:0)+(T.debt>=100000?1:0)}];
const TRL={true:'verdadero',false:'falso',partial:'parcialmente verdadero',outdated:'desactualizado',unverifiable:'imposible de comprobar'};
const mult=f=>f.truth==='true'?1:f.truth==='partial'?.5:0;
const claimTxt=(f,c)=>c==='N'?f.alt:f.text;
const holdersOf=(r,f)=>{const s=new Set();for(const ru of Object.values(r.rumors))if(ru.fid===f.id)s.add(ru.owner);for(const p of plist(r))if(p.heard.some(h=>h.fid===f.id))s.add(p.id);return [...s].map(i=>r.players[i]).filter(Boolean);};
function spreadRev(r,rr){while(rr<=r.cfg.rounds&&(r.revCount[rr]||0)>=3)rr++;if(rr>r.cfg.rounds)return null;r.revCount[rr]=(r.revCount[rr]||0)+1;return rr;}
function mkStatic(r){let pool=RUM.map((e,i)=>({e,i})).filter(x=>!r.usedF.includes(x.i));if(!pool.length){r.usedF=[];pool=RUM.map((e,i)=>({e,i}));}
 const w=x=>x.e[1]<0?1.2:1;let t=pool.reduce((s,x)=>s+w(x),0)*Math.random(),pk=pool[0];for(const x of pool){t-=w(x);if(t<=0){pk=x;break;}}
 const e=pk.e,fl=e[6]||'',hasFx=Object.keys(e[5]).length>0;r.usedF.push(pk.i);
 const al=[['true',.34],['false',.2]];if(fl.includes('p')&&hasFx)al.push(['partial',.14]);if(fl.includes('o'))al.push(['outdated',.1]);if(fl.includes('u'))al.push(['unverifiable',.14]);
 let q=al.reduce((s,x)=>s+x[1],0)*Math.random(),truth='true';for(const [k,v] of al){q-=v;if(q<=0){truth=k;break;}}
 const at=fl.includes('s')?'start':'resolve';let reveal=null;if(truth!=='unverifiable')reveal=spreadRev(r,r.round+(at==='start'?(Math.random()<.5?1:2):[1,1,1,2,2,3][Math.random()*6|0]));
 return {id:uid(),kind:'static',cat:e[0],tone:e[1],text:e[2],alt:'Es falso que «'+e[2].replace(/\.$/,'')+'»',ok:e[3],no:e[4],fx:e[5],at,truth,round:r.round,reveal,hintAt:reveal&&reveal-r.round>=2?reveal-1:null,status:'open',hint:null};}
function mkDyn(r,ps){const T=pick(ps),tp=pick(DYN),cur=tp.f(r,T);let pos=true;
 if(!tp.cmp){pos=tp.act?Math.random()<.5:(Math.random()<.65?!!cur:!cur);}
 const txt=(pos?tp.p:tp.n).replace('{T}',T.name),alt=(pos?tp.n:tp.p).replace('{T}',T.name);
 const reveal=tp.act?r.round:spreadRev(r,r.round+(Math.random()<.5?1:2));
 return {id:uid(),kind:'dyn',cat:'jug',tone:0,text:txt,alt:tp.cmp?'Es falso que '+tp.p.replace('{T}',T.name).replace(/\.$/,''):alt,tgt:T.id,tpl:tp.id,pos,emit:cur,fx:{},at:'resolve',truth:null,round:r.round,reveal,hintAt:null,status:'open',hint:null};}
function emitFacts(r){const ps=plist(r);if(!ps.length)return;const n=Math.min(4,1+Math.ceil(ps.length/2));
 for(let i=0;i<n;i++){const f=ps.length>=2&&Math.random()<.28?mkDyn(r,ps):mkStatic(r);const pool=shuffle(ps.filter(p=>p.id!==f.tgt));if(!pool.length)continue;
  f.circ=pool.length>=2&&Math.random()<.4;const k=f.circ?Math.min(pool.length,Math.random()<.5?2:3):1;f.holders=pool.slice(0,k).map(p=>p.id);r.facts[f.id]=f;
  for(const pid of f.holders){const rid=uid();r.rumors[rid]={id:rid,owner:pid,fid:f.id,round:r.round,sold:0};r.players[pid].fr.push(rid);}}}
function dynTruth(r,f){const T=r.players[f.tgt],tp=DYN.find(x=>x.id===f.tpl),v=tp.f(r,T);if(tp.cmp)return v===2?'true':v===1?'partial':'false';
 const now=f.pos?!!v:!v;if(tp.act)return now?'true':'false';const was=f.pos?!!f.emit:!f.emit;return now?'true':was?'outdated':'false';}
function fxTxt(f,m){const x=f.fx,t={},o=[];for(const k of ['work','study','exp','inc','mkt'])if(x[k])t[k]=x[k]*m;if(x.debt)t.debt=.04+x.debt*m;if(x.sav)t.sav=.01+x.sav*m;if(x.cash)t.cash=R(x.cash*m);if(x.hit)t.hit=[R(x.hit[0]*m),R(x.hit[1]*m)];
 for(const k of ['incRole','workRole'])if(x[k]){t[k]={};for(const [a,b] of Object.entries(x[k]))t[k][a]=b*m;}
 delete t.mkt0;const e=effs({...t,mkt:t.mkt});const out=e.filter(y=>!y.t.startsWith('Inversiones: variación')||t.mkt).map(y=>y.t);
 if(x.biz)out.push(`Negocios conjuntos +${Math.round(x.biz*m*100)}% de rendimiento`);if(x.certFee)out.push('Certificados a $'+(m===1?2500:3750));if(x.loanCap)out.push('Tope de interés en préstamos: '+(m===1?30:40)+'%');if(x.certLoan)out.push('Préstamos sobre $'+(m===1?'100.000':'150.000')+' exigen certificado');if(x.opp)out.push('Nueva subasta de oportunidad');if(x.repBonus)out.push('Quien cumpla acuerdos gana +0,5 de reputación');return out.join('; ');}
function factVerdict(r,f,c,box){const S=r.players[c.seller],Bu=r.players[c.buyer],t=f.truth;if(t==='unverifiable'){c.verdict='sin confirmar';return;}
 const v=t==='partial'?'parcial':t==='outdated'?'desactualizado':(c.claim==='P')===(t==='true')?'verdadero':'falso',lie=c.claim!==c.known&&v==='falso';c.verdict=v;c.lie=lie;
 if(v==='verdadero')S.st.rTrue++;else if(v==='falso')S.st.rFalse++;else S.st.rImp++;
 const base=`Rumor de ${S.name} a ${Bu.name} («${claimTxt(f,c.claim).replace(/\.$/,'')}») → ${v}.`;
 S[box].push(base+(lie?' Tu propia fuente decía lo contrario: engaño demostrado, reputación −2.':v==='falso'?' Fue información errónea de buena fe: sin sanción.':''));
 Bu[box].push(base+(lie?' El vendedor tenía información contraria: engaño demostrado.':v==='falso'?' El vendedor transmitió lo que sabía.':v==='parcial'||v==='desactualizado'?' La información era incompleta o vieja: no se considera engaño.':''));
 const e={r:r.round,s:S.name,b:Bu.name,claim:c.claim,txt:claimTxt(f,c.claim),price:c.price,verdict:v,lie,fact:1};S.rlog.push(e);Bu.rlog.push(e);const h=Bu.heard.find(x=>x.cid===c.id);if(h)h.verdict=v;
 if(lie){S.rep=clamp(S.rep-2,0,10);S.st.lies++;hst(r,S,`Engaño demostrado: rumor vendido a ${Bu.name}`);hst(r,Bu,`Detectó un engaño de ${S.name} en un rumor`);}
 else if(v==='verdadero'&&c.price>=10000){repAdd(S,.5,'rum',Bu.id);hst(r,S,`Vendió un rumor verdadero a ${Bu.name}`);}}
function revealFact(r,f,box){f.status='revealed';f.revRound=r.round;const m=mult(f),eff=f.kind==='static'&&m>0&&Object.keys(f.fx).length?fxTxt(f,m):'';
 const base=`«${f.text.replace(/\.$/,'')}» → ${TRL[f.truth]}.`,body=f.kind==='static'?(f.truth==='true'?f.ok:f.truth==='partial'?'Solo en parte; el efecto es la mitad. '+f.ok:f.truth==='outdated'?'Era cierto hace un tiempo, pero ya no aplica.':f.truth==='false'?f.no:''):'';
 const hold=holdersOf(r,f);for(const p of hold){p[box].push(`📬 Rumor ${base} ${body}${eff?' Efecto: '+eff+'.':''}`.trim());p.flog.push({r:r.round,t:f.text,v:f.truth,eff,cat:RCAT[f.cat]});if(p.flog.length>14)p.flog.shift();}
 if(eff){for(const p of plist(r))if(!hold.includes(p))p[box].push(`📬 Noticia confirmada: ${f.ok} (${eff})`);r.log.push({r:r.round,x:`📬 Noticia confirmada: ${f.ok} (${eff})`});}
 for(const c of Object.values(r.comms))if(c.fid===f.id&&!c.verdict)factVerdict(r,f,c,box);}
function startFacts(r){r.rules={};for(const f of Object.values(r.facts)){if(f.status!=='open'||f.at!=='start'||f.reveal!==r.round)continue;const m=mult(f);
 if(m)for(const [k,v] of Object.entries(f.fx)){if(k==='loanCap')r.rules.loanCap=m===1?1.3:1.4;else if(k==='certLoan')r.rules.certLoan=m===1?100000:150000;else if(k==='certFee')r.rules.certFee=m===1?2500:3750;else if(k==='opp')spawnOpp(r,v,m===1?1:1.25);}
 revealFact(r,f,'news');}}
function spawnOpp(r,k,mu){const o=OPPS.find(x=>x.k===k);if(o)r.opps.push({id:uid(),...o,base:Math.round(o.base*mu/1000)*1000,status:'open',bids:{}});}
function resolveFx(r){const fx={};r.bizBoost=0;const add=(k,v)=>{fx[k]=(fx[k]||0)+v;};
 for(const f of Object.values(r.facts)){if(f.status!=='open'||f.at!=='resolve'||f.reveal!==r.round||f.kind!=='static')continue;const m=mult(f);if(!m)continue;
  for(const [k,v] of Object.entries(f.fx)){if(['work','study','exp','inc','debt','sav'].includes(k))add(k,v*m);else if(k==='mkt')add('rmkt',v*m);else if(k==='cash')add('cash',R(v*m));else if(k==='hit'&&!fx.hit)fx.hit=[R(v[0]*m),R(v[1]*m)];else if(k==='incRole'||k==='workRole'){fx[k]=fx[k]||{};for(const [a,b] of Object.entries(v))fx[k][a]=(fx[k][a]||0)+b*m;}else if(k==='biz')r.bizBoost+=v*m;else if(k==='repBonus')add('repBonus',m);}}
 return fx;}
function mergeFx(ev,fx){const e={...ev};for(const k of ['work','study','exp','inc'])if(fx[k])e[k]=(e[k]||0)+fx[k];if(fx.debt)e.debt=(e.debt!==undefined?e.debt:.04)+fx.debt;if(fx.sav)e.sav=(e.sav!==undefined?e.sav:.01)+fx.sav;if(fx.rmkt)e.rmkt=fx.rmkt;if(fx.cash)e.cash=(e.cash||0)+fx.cash;if(fx.hit&&!e.hit)e.hit=fx.hit;
 for(const k of ['incRole','workRole'])if(fx[k]){e[k]={...(e[k]||{})};for(const [a,b] of Object.entries(fx[k]))e[k][a]=(e[k][a]||0)+b;}return e;}
function giveHint(r,f){let l=f.truth==='true'||f.truth==='partial'?'cierto':'dudoso';if(Math.random()<.25)l=l==='cierto'?'dudoso':'cierto';f.hint=`Indicio no concluyente: parece más bien ${l}.`;for(const p of holdersOf(r,f))p.lines.push(`🔎 «${f.text.replace(/\.$/,'')}»: ${f.hint}`);}
function settleFacts(r){const fx=r.curFx||{};
 for(const f of Object.values(r.facts)){if(f.status!=='open')continue;
  if(f.at==='resolve'&&f.reveal===r.round){if(f.kind==='dyn')f.truth=dynTruth(r,f);revealFact(r,f,'lines');}
  else if(f.hintAt===r.round&&!f.hint)giveHint(r,f);}
 if(fx.repBonus)for(const p of plist(r))if(p.okRound)repAdd(p,.5*fx.repBonus,'fxrep','r'+r.round);}
function unconfirmFacts(r){for(const f of Object.values(r.facts)){if(f.status!=='open')continue;f.status='unconfirmed';for(const p of holdersOf(r,f)){p.flog.push({r:r.round,t:f.text,v:'unverifiable',eff:'',cat:RCAT[f.cat]});if(p.flog.length>14)p.flog.shift();}}}
const dupOf=(r,me,o)=>{const ru=r.rumors[o.rid];if(!ru)return false;if(me.rumorId===o.rid)return true;if(ru.fid)return me.fr.some(x=>r.rumors[x]&&r.rumors[x].fid===ru.fid)||me.heard.some(h=>h.fid===ru.fid);return me.heard.some(h=>h.rid===o.rid);};
const factInfo=(r,o)=>{if(o.kind!=='rumor')return {};const ru=r.rumors[o.rid];if(!ru||!ru.fid)return {txt:'el mercado '+(o.claim==='up'?'sube':'baja')};const f=r.facts[ru.fid];return {txt:claimTxt(f,o.claim),catName:RCAT[f.cat],age:r.round-f.round,circ:f.circ,fact:1};};
function checkAdvance(r){if(r.phase==='neg'||r.phase==='act'){const c=plist(r).filter(p=>p.ws);if(c.length&&c.every(p=>p.locked))advance(r);}}
// ===== VICTORIA: hay que cumplir al menos 2 de 4 hitos para ser elegible =====
const HIT={need:2,invMin:5000,loanMin:50000,pactMin:20000};
// Registra un hito con datos reales. Cada hito cuenta una sola vez y un mismo logro (src) no puede cumplir dos hitos.
function hitoMark(p,key,src,txt){if(p.hit[key]||(src&&p.used[src]))return false;p.hit[key]=txt;if(src)p.used[src]=1;return true;}
function hitosOf(p){const e0=ROLES[p.role].edu,g=p.invGain,H=[
 {k:'edu',ok:p.edu>e0,txt:p.edu>e0?`Educación ${e0} → ${p.edu}`:`Sin subir de nivel (educación ${p.edu})`},
 {k:'inv',ok:g>=HIT.invMin,txt:g>=HIT.invMin?`Ganancia neta en inversiones: +$${R(g)}`:g>0?`Ganancia neta de $${R(g)}: no alcanza el mínimo de $${HIT.invMin}`:g<0?`Pérdida neta en inversiones: −$${R(-g)}`:'Sin ganancias en inversiones'},
 {k:'neg',ok:!!p.hit.neg,txt:p.hit.neg||'Sin ganancia real en un negocio u oportunidad comercial'},
 {k:'acu',ok:!!p.hit.acu,txt:p.hit.acu||'Sin contrato o acuerdo completado con éxito'}];const n=H.filter(x=>x.ok).length;return {hitos:H,nh:n,elig:n>=HIT.need};}
function setWinner(r){const el=r.results.filter(x=>x.elig);r.results.forEach(x=>x.winner=false);
 if(el.length){el[0].winner=true;r.winner=el[0].id;r.noWinner=null;}
 else{r.winner=null;r.noWinner=`Nadie cumplió al menos ${HIT.need} de los 4 hitos (${r.results.map(x=>x.name+': '+x.nh).join(', ')}). Sin jugadores elegibles no hay ganador, aunque haya puntajes.`;}}
function finish(r){unconfirmFacts(r);r.phase='end';const ps=plist(r);r.results=ps.map(p=>({id:p.id,name:p.name,role:ROLES[p.role].n,cash:R(p.cash),sav:R(p.sav),inv:R(p.inv),debt:R(p.debt),nw:R(nw(p)),edu:p.edu,wb:p.wb,rep:p.rep,done:p.done,defaults:p.defaults,goal:GOALS[p.goal].t,...score(p),learn:p.notes.slice(-3),...hitosOf(p)})).sort((a,b)=>b.total-a.total);setWinner(r);
 const best=(f,min)=>{const s=[...ps].sort((a,b)=>f(b)-f(a))[0];return s&&f(s)>min?s.name:'—';};
 r.awards=[{k:'Mejor negociador (más contratos cumplidos)',v:best(p=>p.done,0)},{k:'Mejor administrador (más ahorros)',v:best(p=>p.sav,0)},{k:'Mejor inversionista (mayor ganancia)',v:best(p=>p.invGain,0)},{k:'Mayor recuperación (más bienestar)',v:best(p=>p.wb,0)},{k:'Mejor reputación contractual',v:best(p=>p.rep-p.defaults*.01,0)}];}
function advance(r){if(r.phase==='neg'){closeAuction(r);r.phase='act';r.deadline=Date.now()+r.cfg.actSec*1000;plist(r).forEach(p=>p.locked=false);}
 else if(r.phase==='act')resolve(r);else if(r.phase==='res')nextRound(r);}
const statusOf=(r,p)=>{if(r.phase==='lobby'||r.round<2)return 'desconocido';const liq=(p.cash+p.sav)/p.exp;if(p.inv>0&&p.inv/Math.max(1,nw(p)+p.debt)>.4)return 'arriesgado';if(liq<1||p.debt>p.cash+p.sav+p.inv)return 'vulnerable';return 'estable';};
function view(r,me){const ps=plist(r),end=r.phase==='end';
 const v={t:'state',now:Date.now(),code:r.code,phase:r.phase,round:r.round,rounds:r.cfg.rounds,deadline:r.deadline,cfg:r.cfg,host:r.hostId===me.id,meId:me.id,event:evView(r.event),
  players:ps.map(p=>({id:p.id,name:p.name,mask:p.mask,on:!!p.ws,host:p.id===r.hostId,rep:p.rep===undefined?'—':p.rep>=7?'Alta':p.rep>=4?'Media':'Baja',status:statusOf(r,p),picked:!!p.pick,repN:p.rep===undefined?null:Math.round(p.rep*10)/10,card:p.st?{st:p.st,h:p.hist.slice(-6)}:null,locked:r.phase==='act'||r.phase==='neg'?p.locked:false,action:r.phase==='res'||end?r.reveal[p.id]:undefined})),
  log:r.log.slice(-30),actions:ACTIONS};
 if(r.phase==='lobby'){v.pick=me.pick;v.roles=Object.entries(ROLES).map(([k,b])=>({k,n:b.n,d:b.d,cash:b.cash,sav:b.sav,debt:b.debt,inc:b.inc,exp:b.exp,edu:b.edu,ico:b.ico,col:b.col,pros:b.pros,cons:b.cons,tip:b.tip}));}
 if(r.phase!=='lobby'){const R_=ROLES[me.role];v.me={ico:R_.ico,col:R_.col,goalProg:clamp(GPROG[me.goal](me),0,1),role:R_.n,desc:R_.d,cash:R(me.cash),sav:R(me.sav),inv:R(me.inv),debt:R(me.debt),inc:me.inc,exp:me.exp,edu:me.edu,wb:me.wb,rep:me.rep,nw:R(nw(me)),goal:GOALS[me.goal].t,action:me.action,locked:me.locked,lines:me.lines,rumor:me.rumor,done:me.done};
  v.negs=Object.values(r.negs).filter(n=>n.a===me.id||n.b===me.id).map(n=>({...n,offers:Object.values(r.offers).filter(o=>o.neg===n.id).map(o=>{const {known,...q}=o,cs=o.cert&&r.certs[o.cert];return {...q,sold:o.rid&&r.rumors[o.rid]?r.rumors[o.rid].sold:0,repayEff:o.kind==='loan'?ABIL.loanRepay(r.players[o.borrower],o.amount,o.repay):undefined,bizShare:o.kind==='biz'?ABIL.shareEff(r.players[o.from],r.players[o.to],o.share):undefined,dup:o.kind==='rumor'&&dupOf(r,me,o),...factInfo(r,o),certInfo:cs?{c:cs.concept,thr:cs.thr,st:certStatus(r,cs)}:null};})}));
  v.contracts=Object.values(r.contracts).filter(c=>c.lender===me.id||c.borrower===me.id);
  Object.assign(v.me,{hasRumor:!!(me.rumorId&&r.rumors[me.rumorId]),rumorSays:me.rumorId&&r.rumors[me.rumorId]?r.rumors[me.rumorId].says:null,heard:me.heard.filter(h=>h.fid?r.facts[h.fid].status==='open':h.round===r.round).map(h=>({cid:h.cid,claim:h.claim,from:h.from,hops:h.hops,fid:h.fid||null,txt:h.fid?claimTxt(r.facts[h.fid],h.claim):null,catName:h.fid?RCAT[r.facts[h.fid].cat]:null,age:h.fid?r.round-r.facts[h.fid].round:0})),facts:me.fr.map(rid=>{const ru=r.rumors[rid],f=ru&&r.facts[ru.fid];return f&&f.status==='open'?{rid,cat:f.cat,catName:RCAT[f.cat],text:f.text,circ:f.circ,age:r.round-f.round,hint:f.hint}:null;}).filter(Boolean),news:me.news,flog:me.flog,rlog:me.rlog.slice(-8),myhist:me.hist,reserved:lockedOf(r,me),certN:me.certN});
  v.opps=r.opps.map(o=>({id:o.id,k:o.k,ico:o.ico,n:o.n,d:o.d,base:o.base,val:o.val,risk:o.risk,mine:o.fav.includes(me.role),status:o.status,my:o.bids[me.id]?o.bids[me.id].amt:null,res:o.res||null,winner:o.winner?r.players[o.winner].name:null,price:o.price||null}));
  v.certs=Object.values(r.certs).filter(c=>c.round===r.round).map(c=>({id:c.id,owner:c.owner,concept:c.concept,thr:c.thr,status:certStatus(r,c)}));v.fee=(r.rules&&r.rules.certFee)||FEE;v.rules=[r.rules.loanCap?'Tope de interés en préstamos: '+Math.round((r.rules.loanCap-1)*100)+'%':null,r.rules.certLoan?'Préstamos sobre $'+r.rules.certLoan.toLocaleString('es-CL')+' exigen certificado vigente':null,r.rules.certFee?'Certificados a $'+r.rules.certFee.toLocaleString('es-CL'):null].filter(Boolean);v.thr=THR;v.conc=CONC;
  v.deals=[...Object.values(r.bizs).filter(z=>z.a===me.id||z.b===me.id).map(z=>{const A=z.a===me.id;return {kind:'biz',id:z.id,other:A?z.b:z.a,capMine:A?z.capA:z.capB,capOther:A?z.capB:z.capA,share:A?z.share:100-z.share,reqMine:A?z.reqA:z.reqB,reqOther:A?z.reqB:z.reqA,status:z.status};}),...Object.values(r.pacts).filter(z=>z.a===me.id||z.b===me.id).map(z=>{const A=z.a===me.id;return {kind:'pact',id:z.id,other:A?z.b:z.a,reqMine:A?z.reqA:z.reqB,reqOther:A?z.reqB:z.reqA,fine:z.fine,reward:z.reward,pays:A,status:z.status};})];}
 if(end){v.results=r.results;v.awards=r.awards;v.winnerId=r.winner;v.noWinner=r.noWinner;v.hitoNeed=HIT.need;}return v;}
function bc(r){for(const p of plist(r))if(p.ws&&p.ws.readyState===1)p.ws.send(JSON.stringify(view(r,p)));}
const err=(ws,m)=>ws.readyState===1&&ws.send(JSON.stringify({t:'err',m}));
function handle(ws,m){let r=ws.room,me=ws.pid&&r&&r.players[ws.pid];
 if(m.t==='create'){r=newRoom();me=addPlayer(r,m.name);ws.room=r;ws.pid=me.id;me.ws=ws;ws.send(JSON.stringify({t:'session',code:r.code,id:me.id,token:me.token}));return bc(r);}
 if(m.t==='join'){r=rooms[String(m.code||'').toUpperCase()];if(!r)return err(ws,'Código inexistente.');
  let p=m.token&&plist(r).find(x=>x.token===m.token);
  if(!p){if(r.phase!=='lobby')return err(ws,'La partida ya comenzó.');if(r.order.length>=6)return err(ws,'Sala llena (máx. 6).');p=addPlayer(r,m.name);}
  if(p.ws&&p.ws!==ws)try{p.ws.close();}catch(e){}
  p.ws=ws;ws.room=r;ws.pid=p.id;ws.send(JSON.stringify({t:'session',code:r.code,id:p.id,token:p.token}));return bc(r);}
 if(!me)return err(ws,'Sin sesión.');
 const ph=r.phase,sm=(a,b)=>(a.a===b||a.b===b);
 switch(m.t){
 case 'cfg':if(me.id!==r.hostId||ph!=='lobby')return;r.cfg.negSec=clamp(+m.negSec||150,90,240);r.cfg.rounds=clamp(+m.rounds||7,5,8);break;
 case 'role':if(ph!=='lobby'||!ROLES[m.r])return;me.pick=m.r;break;
 case 'kick':if(me.id!==r.hostId||ph!=='lobby'||m.id===me.id)return;{const k=r.players[m.id];if(!k)return;if(k.ws){k.ws.room=null;k.ws.send(JSON.stringify({t:'kicked'}));}delete r.players[m.id];r.order=r.order.filter(i=>i!==m.id);}break;
 case 'start':if(me.id!==r.hostId||ph!=='lobby')return;if(r.order.length<2)return err(ws,'Se necesitan al menos 2 jugadores.');startGame(r);break;
 case 'act':if(ph!=='act'||me.locked||!ACTIONS[m.a])return;me.action=m.a;break;
 case 'lock':if(ph!=='neg'&&ph!=='act')return;if(ph==='act'&&!me.action)return err(ws,'Elige una acción primero.');me.locked=true;break;
 case 'invite':{if(ph!=='neg')return err(ws,'Solo en la fase de negociación.');const o=r.players[m.to];if(!o||o.id===me.id)return;
  if(Object.values(r.negs).some(n=>n.status!=='closed'&&sm(n,me.id)&&sm(n,o.id)))return err(ws,'Ya hay una negociación con ese jugador.');
  const id=uid();r.negs[id]={id,a:me.id,b:o.id,status:'pending',msgs:[]};break;}
 case 'respond':{const n=r.negs[m.id];if(!n||n.b!==me.id||n.status!=='pending'||ph!=='neg')return;n.status=m.accept?'open':'closed';break;}
 case 'chat':{const n=r.negs[m.id];if(!n||n.status!=='open'||!sm(n,me.id)||ph!=='neg')return;const x=String(m.text||'').trim().slice(0,140);if(!x)return;if(n.msgs.length>=60)return;n.msgs.push({from:me.id,x});break;}
 case 'offer':{const n=r.negs[m.id];if(!n||n.status!=='open'||!sm(n,me.id)||ph!=='neg')return;
  const amount=Math.floor(+m.amount),repay=Math.floor(+m.repay),due=Math.floor(+m.due);
  if(!(amount>=10000&&amount<=200000)||!(repay>=amount&&repay<=amount*1.8)||!(due>=1&&due<=3)||r.round+due>r.cfg.rounds)return err(ws,'Oferta inválida: monto $10.000–$200.000, devolución hasta 150%, plazo 1–3 rondas (dentro de la partida).');
  const other=n.a===me.id?n.b:n.a;const lender=m.kind==='lend'?me.id:other,borrower=m.kind==='lend'?other:me.id;const capm=Math.min(r.players[borrower].rep<4?1.8:1.5,(r.rules&&r.rules.loanCap)||9);if(repay>amount*capm)return err(ws,r.rules&&r.rules.loanCap&&capm===r.rules.loanCap?'Esta ronda rige un tope de interés de '+Math.round((capm-1)*100)+'% (noticia confirmada).':'Interés máximo 50%; solo con prestatarios de reputación baja se admite hasta 80%.');const cs=m.cert&&r.certs[m.cert];
  for(const o of Object.values(r.offers))if(o.neg===n.id&&o.from===me.id&&o.status==='pending')o.status='withdrawn';
  const id=uid();r.offers[id]={id,kind:'loan',neg:n.id,from:me.id,lender,borrower,amount,repay,due,status:'pending',cert:cs&&cs.owner===borrower?cs.id:undefined};break;}
 case 'accept':{const o=r.offers[m.id];if(o&&o.kind&&o.kind!=='loan'){acceptDeal(r,me,o,ws);break;}if(!o||o.status!=='pending'||o.from===me.id||(o.lender!==me.id&&o.borrower!==me.id)||ph!=='neg')return;
  const n=r.negs[o.neg];if(!n||n.status!=='open')return;const l=r.players[o.lender],b=r.players[o.borrower];
  if(l.cash<o.amount)return err(ws,'El prestamista no tiene suficiente efectivo.');
  const owed=Object.values(r.contracts).filter(c=>c.borrower===b.id&&c.status==='active').reduce((s,c)=>s+c.repay,0);const cs=o.cert&&r.certs[o.cert],bonus=cs&&cs.owner===b.id&&certStatus(r,cs)==='vigente'?Math.min(cs.thr,200000)*.5:0,lim=100000+b.rep*40000+bonus;if(owed+o.repay>lim)return err(ws,'Supera el límite de deuda del prestatario según su reputación ($'+Math.round(lim).toLocaleString('es-CL')+').');
  if(r.rules&&r.rules.certLoan&&o.amount>r.rules.certLoan&&!bonus)return err(ws,'Esta ronda los préstamos sobre $'+r.rules.certLoan.toLocaleString('es-CL')+' exigen un certificado vigente del prestatario (noticia confirmada).');
  if(b.rep<2&&!bonus)return err(ws,'La reputación del prestatario es demasiado baja (un certificado vigente permite compensarlo).');
  const repay=ABIL.loanRepay(b,o.amount,o.repay);
  o.status='accepted';l.cash-=o.amount;b.cash+=o.amount;const id=uid();r.contracts[id]={id,lender:l.id,borrower:b.id,amount:o.amount,repay,dueRound:r.round+o.due,status:'active'};
  l.lines.push(`Contrato: prestaste $${o.amount} a ${b.name}, te devolverá $${repay} en la ronda ${r.round+o.due}.`);b.lines.push(`Contrato: recibiste $${o.amount} de ${l.name}; debes $${repay} en la ronda ${r.round+o.due}.`);break;}
 case 'leave':{const ing=ph!=='lobby';if(!ing){delete r.players[me.id];r.order=r.order.filter(i=>i!==me.id);if(r.hostId===me.id)r.hostId=r.order.find(i=>r.players[i].ws&&r.players[i].ws!==ws)||r.order[0]||null;if(!r.order.length)delete rooms[r.code];}else{me.ws=null;}
  ws.room=null;ws.pid=null;ws.send(JSON.stringify({t:'left',inGame:ing}));if(rooms[r.code]){if(ing)checkAdvance(r);bc(r);}return;}
 case 'reject':{const o=r.offers[m.id];if(!o||o.status!=='pending'||ph!=='neg'||o.from===me.id)return;if(![o.to,o.lender,o.borrower].includes(me.id))return;o.status='rejected';break;}
 case 'deal':{const n=r.negs[m.id];if(!n||n.status!=='open'||!sm(n,me.id)||ph!=='neg')return err(ws,'Solo en la fase de negociación.');const to=n.a===me.id?n.b:n.a,id=uid(),base={id,neg:n.id,from:me.id,to,status:'pending'};
  if(m.kind==='rumor'){const price=Math.floor(+m.price||0);if(price<0||price>100000)return err(ws,'Precio inválido: de $0 a $100.000.');
   let rid,known,hops=0,fid,claim;const mk=c=>c==='up'||c==='down'?c:null;
   if(m.src==='orig'){claim=mk(m.claim);const ru=me.rumorId&&r.rumors[me.rumorId];if(!ru||ru.round!==r.round)return err(ws,'No tienes un rumor propio esta ronda.');rid=ru.id;known=ru.says;}
   else if(typeof m.src==='string'&&m.src.startsWith('f:')){const ru=r.rumors[m.src.slice(2)];if(!ru||ru.owner!==me.id||!ru.fid||r.facts[ru.fid].status!=='open')return err(ws,'No tienes ese rumor o ya se confirmó.');claim=m.claim==='N'?'N':'P';rid=ru.id;fid=ru.fid;known='P';}
   else{const h=me.heard.find(x=>x.cid===m.src&&(x.fid?r.facts[x.fid].status==='open':x.round===r.round));if(!h)return err(ws,'No tienes ese rumor o ya se confirmó.');rid=h.rid;known=h.claim;hops=h.hops;fid=h.fid;claim=h.fid?(m.claim==='N'?'N':'P'):mk(m.claim);}
   if(!claim)return err(ws,'Rumor inválido: elige qué afirmas.');
   if(Object.values(r.offers).some(o=>o.kind==='rumor'&&o.from===me.id&&o.to===to&&o.rid===rid&&!['withdrawn','rejected'].includes(o.status)))return err(ws,'Ya le ofreciste ese rumor a este jugador.');
   r.offers[id]={...base,kind:'rumor',rid,fid,claim,known,price,hops,round:r.round};}
  else if(m.kind==='biz'){const cA=Math.floor(+m.capA),cB=Math.floor(+m.capB),sh=Math.floor(+m.share),rA=m.reqA||'',rB=m.reqB||'';if(!(cA>=20000&&cA<=150000)||!(cB>=20000&&cB<=150000)||!(sh>=10&&sh<=90)||(rA&&!ACTIONS[rA])||(rB&&!ACTIONS[rB]))return err(ws,'Negocio inválido: capital de $20.000 a $150.000 por socio y reparto entre 10% y 90%.');
   r.offers[id]={...base,kind:'biz',capA:cA,capB:cB,share:sh,reqA:rA,reqB:rB};}
  else if(m.kind==='pact'){const f=Math.floor(+m.fine||0),w=Math.floor(+m.reward||0);if(!ACTIONS[m.reqA]||!ACTIONS[m.reqB]||f<0||f>50000||w<0||w>50000)return err(ws,'Pacto inválido: elige acciones; multa y recompensa de $0 a $50.000.');
   r.offers[id]={...base,kind:'pact',reqA:m.reqA,reqB:m.reqB,fine:f,reward:w};}
  else return;break;}
 case 'cert':{if(ph!=='neg')return err(ws,'Solo en la fase de negociación.');const c=CONC[m.concept]?m.concept:null,thr=THR.includes(+m.thr)?+m.thr:null;if(!c||!thr)return;if(me.certN>=3)return err(ws,'Máximo 3 certificados por ronda.');
  const fee=(r.rules&&r.rules.certFee)||FEE;if(me.cash<fee)return err(ws,'No tienes efectivo para la comisión de $'+fee.toLocaleString('es-CL')+'.');if(cval(me,c)-(c==='sav'?0:fee)<thr)return err(ws,'No cumples el umbral de '+CONC[c]+': no se emitió el certificado.');
  me.cash-=fee;me.certN++;const id=uid();r.certs[id]={id,owner:me.id,concept:c,thr,round:r.round,t:++r.seq};me.st.certs++;hst(r,me,`Emitió un certificado de ${CONC[c]} ≥ $${thr}`);break;}
 case 'bid':{if(ph!=='neg')return err(ws,'Solo en la fase de negociación.');const o=r.opps.find(x=>x.id===m.id);if(!o||o.status!=='open')return;const amt=Math.floor(+m.amount);if(!(amt>=1000&&amt<=1000000))return err(ws,'Oferta inválida.');
  const old=o.bids[me.id];if(amt>me.cash+(old?old.amt:0))return err(ws,'No tienes ese dinero disponible (el efectivo comprometido no cuenta).');if(old)me.cash+=old.amt;me.cash-=amt;o.bids[me.id]={amt,t:++r.seq};break;}
 case 'unbid':{if(ph!=='neg')return;const o=r.opps.find(x=>x.id===m.id);if(!o||o.status!=='open'||!o.bids[me.id])return;me.cash+=o.bids[me.id].amt;delete o.bids[me.id];break;}
 case 'withdraw':{const o=r.offers[m.id];if(!o||o.from!==me.id||o.status!=='pending')return;o.status='withdrawn';break;}
 default:return;}
 // avance anticipado cuando todos los conectados confirmaron
 if((r.phase==='neg'||r.phase==='act')){const c=plist(r).filter(p=>p.ws);if(c.length&&c.every(p=>p.locked))advance(r);}
 bc(r);}
