/*
 * Dots N Boxes AI — game + application logic
 *
 * ES module. Imports { t, applyStaticI18n } from ./i18n.js and translates the
 * static markup on boot. All user-facing strings go through t(); AI prompt
 * and system strings intentionally remain English (except the "thought"
 * field, which is requested in the page language via AI_LANG_NOTE).
 *
 * Game: the classic dots and boxes game on a 5 × 5 grid of dots (4 × 4
 * boxes, 40 edges). Join two neighbouring dots to draw an edge; whoever
 * closes the fourth side of a box claims it and moves again. Most boxes
 * when all 40 edges are drawn wins.
 *
 * Built-in engine: a local opponent that takes every box on offer, refuses
 * to hand over a third side while a safe edge exists, and gives away the
 * shortest chain when forced — always available as the zero-setup fallback,
 * so the game is fully playable offline.
 *
 * Optional AI opponent via any OpenAI-compatible chat-completions endpoint
 * (BYOK — bring your own key); every AI edge is validated against the edges
 * still open before it is drawn, with up to three re-asks on illegal
 * replies. Storage: localStorage key 'dotsnboxes-ai' (kept for
 * save compatibility).
 */

import { t, applyStaticI18n } from './i18n.js';
const AI_LANG_NAME={en:'English',zh:'Chinese',hi:'Hindi',es:'Spanish',fr:'French',id:'Indonesian',pt:'Portuguese',ru:'Russian',ar:'Arabic',ja:'Japanese',ko:'Korean',vn:'Vietnamese'}[(document.documentElement.lang||'en').slice(0,2).toLowerCase()]||'English';
const AI_LANG_NOTE='\nWrite the "thought" field in '+AI_LANG_NAME+'.';


applyStaticI18n();

/* ===== RULES START ===== */
/* Pure dots-and-boxes rules: no DOM, no settings, unit-testable on its own. */
const DOTS=5;                 /* dots per side */
const BN=DOTS-1;              /* boxes per side */
const HCOUNT=DOTS*(DOTS-1);   /* 20 horizontal edges */
const VCOUNT=HCOUNT;          /* 20 vertical edges */
const EDGES=HCOUNT+VCOUNT;    /* 40 edges */
const BOXES=BN*BN;            /* 16 boxes */
const P=1;                    /* the human */
const A=2;                    /* the AI */
const EMPTY=0;
const LETTERS='ABCDE';

/**
Create a fresh edge array with every slot EMPTY.
@returns {number[]} edge owners, length EDGES
 */
function newEdges(){ return new Array(EDGES).fill(EMPTY); }
/**
Create a fresh box-ownership array with every slot EMPTY.
@returns {number[]} box owners (P/A/EMPTY), length BOXES
 */
function newBoxes(){ return new Array(BOXES).fill(EMPTY); }
/**
Edge index of the horizontal edge along the top of box (r,c).
@param {number} r - box row 0..BN-1
@param {number} c - box col 0..BN-1
@returns {number} edge index
 */
function hIdx(r,c){ return r*(DOTS-1)+c; }
/**
Edge index of the vertical edge along the left of box (r,c).
@param {number} r - box row 0..BN-1
@param {number} c - box col 0..BN-1
@returns {number} edge index
 */
function vIdx(r,c){ return HCOUNT+r*DOTS+c; }
/**
Whether an edge index is horizontal.
Edges are numbered 0..19 horizontal (row-major) then 20..39 vertical.
@param {number} i - edge index
@returns {boolean}
 */
function isH(i){ return i<HCOUNT; }
/**
Grid coordinates of the two dots an edge joins.
@param {number} i - edge index
@returns {number[]} [r1, c1, r2, c2]
 */
function edgeDots(i){
  if(isH(i)){
    const r=(i/(DOTS-1))|0, c=i%(DOTS-1);
    return [r,c,r,c+1];
  }
  const j=i-HCOUNT, r=(j/DOTS)|0, c=j%DOTS;
  return [r,c,r+1,c];
}
/**
Human-readable dot label such as "C4" (column letter + 1-based row).
@param {number} r - row 0..DOTS-1
@param {number} c - col 0..DOTS-1
@returns {string}
 */
function dotName(r,c){ return LETTERS.charAt(c)+(r+1); }
/**
Edge name in "D2-D3" form, as shown to the model and in aria labels.
@param {number} i - edge index
@returns {string}
 */
function edgeName(i){ const d=edgeDots(i); return dotName(d[0],d[1])+'-'+dotName(d[2],d[3]); }
/**
Box index for grid position (r,c).
@param {number} r - row 0..BN-1
@param {number} c - col 0..BN-1
@returns {number}
 */
function boxIdx(r,c){ return r*BN+c; }
/**
Inverse of boxIdx.
@param {number} b - box index
@returns {number[]} [row, col]
 */
function boxRC(b){ return [(b/BN)|0, b%BN]; }
/**
The four edge indices surrounding box (r,c).
@param {number} r - box row
@param {number} c - box col
@returns {number[]}
 */
function boxEdges(r,c){ return [hIdx(r,c),hIdx(r+1,c),vIdx(r,c),vIdx(r,c+1)]; }
/**
Boxes an edge borders — border edges touch one box, interior edges two.
@param {number} i - edge index
@returns {number[]} box indices
 */
function edgeBoxes(i){
  const d=edgeDots(i), r=d[0], c=d[1], out=[];
  if(isH(i)){
    if(r>0) out.push(boxIdx(r-1,c));
    if(r<BN) out.push(boxIdx(r,c));
  }else{
    if(c>0) out.push(boxIdx(r,c-1));
    if(c<BN) out.push(boxIdx(r,c));
  }
  return out;
}
/**
Count of still-empty sides of box (r,c).
@param {number[]} edges - edge owners
@param {number} r - box row
@param {number} c - box col
@returns {number} 0..4
 */
function openSides(edges,r,c){
  const sides=boxEdges(r,c);
  let n=0;
  for(let k=0;k<4;k++) if(edges[sides[k]]===EMPTY) n++;
  return n;
}
/**
Unowned boxes whose four sides are all drawn (ready to be claimed).
@param {number[]} edges
@param {number[]} boxes
@returns {number[]} box indices
 */
function closedBoxes(edges,boxes){
  const out=[];
  for(let r=0;r<BN;r++) for(let c=0;c<BN;c++){
    const b=boxIdx(r,c);
    if(boxes[b]) continue;
    if(openSides(edges,r,c)===0) out.push(b);
  }
  return out;
}
/**
Draw edge i for `who` and claim any boxes it closes. Pure rules function.
Mutates both arrays. No-op (drawn:false) on out-of-range or occupied edge.
@param {number[]} edges
@param {number[]} boxes
@param {number} who - P or A
@param {number} i - edge index
@returns {{drawn: boolean, claimed: number[]}}
 */
function drawEdge(edges,boxes,who,i){
  if(!(i>=0 && i<EDGES) || edges[i]!==EMPTY) return {drawn:false,claimed:[]};
  edges[i]=who;
  const claimed=closedBoxes(edges,boxes);
  for(let k=0;k<claimed.length;k++) boxes[claimed[k]]=who;
  return {drawn:true,claimed:claimed};
}
/**
Indices of all still-open edges.
@param {number[]} edges
@returns {number[]}
 */
function legalEdges(edges){
  const out=[];
  for(let i=0;i<EDGES;i++) if(edges[i]===EMPTY) out.push(i);
  return out;
}
/**
How many boxes `who` has claimed.
@param {number[]} boxes
@param {number} who - P or A
@returns {number}
 */
function boxCount(boxes,who){
  let n=0;
  for(let i=0;i<BOXES;i++) if(boxes[i]===who) n++;
  return n;
}
/**
Whether every edge has been drawn (game over).
@param {number[]} edges
@returns {boolean}
 */
function isComplete(edges){ return edges.indexOf(EMPTY)<0; }

/**
Edges that would claim at least one unowned box if drawn now.
@param {number[]} edges
@param {number[]} boxes
@returns {number[]} edge indices
 */
function completingEdges(edges,boxes){
  const out=[];
  const legal=legalEdges(edges);
  for(let k=0;k<legal.length;k++){
    const i=legal[k], near=edgeBoxes(i);
    for(let j=0;j<near.length;j++){
      const rc=boxRC(near[j]);
      if(!boxes[near[j]] && openSides(edges,rc[0],rc[1])===1){ out.push(i); break; }
    }
  }
  return out;
}
/**
How many boxes edge i would claim if drawn now (0, 1 or 2).
@param {number[]} edges
@param {number[]} boxes
@param {number} i - edge index
@returns {number}
 */
function boxesClaimedBy(edges,boxes,i){
  const near=edgeBoxes(i);
  let n=0;
  for(let j=0;j<near.length;j++){
    const b=near[j], rc=boxRC(b);
    if(!boxes[b] && openSides(edges,rc[0],rc[1])===1) n++;
  }
  return n;
}
/**
Would drawing i leave the opponent a box with exactly one open side?
Simulated on a copy with a placeholder owner — only the shape matters,
not the colour.
@param {number[]} edges
@param {number[]} boxes
@param {number} i - edge index
@returns {boolean}
 */
function handsBox(edges,boxes,i){
  const e=edges.slice();
  e[i]=P;                       /* the owner is irrelevant to the shape */
  for(let r=0;r<BN;r++) for(let c=0;c<BN;c++){
    if(boxes[boxIdx(r,c)]) continue;
    if(openSides(e,r,c)===1) return true;
  }
  return false;
}
/**
Simulates the greedy "take every box on offer" run-off for `who` on a copy
of the board — prices how many boxes an opponent collects if given the move.
The BOXES guard caps the loop on pathological input.
@param {number[]} edges
@param {number[]} boxes
@param {number} who - P or A
@returns {number} boxes `who` would take
 */
function cascade(edges,boxes,who){
  const e=edges.slice(), b=boxes.slice();
  let taken=0, guard=0;
  while(guard++<BOXES){
    const list=completingEdges(e,b);
    if(!list.length) break;
    let best=list[0], bestN=-1;
    for(let k=0;k<list.length;k++){
      const n=boxesClaimedBy(e,b,list[k]);
      if(n>bestN){ bestN=n; best=list[k]; }
    }
    const res=drawEdge(e,b,who,best);
    if(!res.drawn) break;
    taken+=res.claimed.length;
  }
  return taken;
}
/**
Uniformly random element of a non-empty list.
@param {Array} list
@returns {*}
 */
function pickOne(list){ return list[(Math.random()*list.length)|0]; }
/**
Boxes that would gain a second side when i is drawn — safe chain building.
@param {number[]} edges
@param {number[]} boxes
@param {number} i - edge index
@returns {number}
 */
function setupCount(edges,boxes,i){
  const e=edges.slice();
  e[i]=P;
  const near=edgeBoxes(i);
  let n=0;
  for(let j=0;j<near.length;j++){
    const b=near[j], rc=boxRC(b);
    if(!boxes[b] && openSides(e,rc[0],rc[1])===2) n++;
  }
  return n;
}
/**
Pick the built-in opponent's edge.
Policy: take every box on offer; else prefer safe edges that build chains;
else give away the shortest chain (lowest opponent cascade).
@param {number[]} edges
@param {number[]} boxes
@param {number} who - P or A
@returns {number} edge index, or -1 when no legal edge remains
 */
function localMove(edges,boxes,who){
  const mine=completingEdges(edges,boxes);
  if(mine.length){
    let best=-1, ties=[];
    for(let k=0;k<mine.length;k++){
      const n=boxesClaimedBy(edges,boxes,mine[k]);
      if(n>best){ best=n; ties=[mine[k]]; }
      else if(n===best) ties.push(mine[k]);
    }
    return pickOne(ties);
  }

  const legal=legalEdges(edges);
  if(!legal.length) return -1;

  const safe=[];
  for(let k=0;k<legal.length;k++) if(!handsBox(edges,boxes,legal[k])) safe.push(legal[k]);
  if(safe.length){
    let best=-1, ties=[];
    for(let k=0;k<safe.length;k++){
      const v=setupCount(edges,boxes,safe[k]);
      if(v>best){ best=v; ties=[safe[k]]; }
      else if(v===best) ties.push(safe[k]);
    }
    return pickOne(ties);
  }

  /* Forced to hand something over: pick the edge whose gift costs the fewest
     boxes to the opponent's cascade. */
  let bestCost=Infinity, worst=[];
  for(let k=0;k<legal.length;k++){
    const e=edges.slice();
    e[legal[k]]=who;
    const cost=cascade(e,boxes,3-who);
    if(cost<bestCost){ bestCost=cost; worst=[legal[k]]; }
    else if(cost===bestCost) worst.push(legal[k]);
  }
  return pickOne(worst);
}

/**
Parse a dot label like "D2" into grid coordinates.
@param {*} value - string such as "D2"
@returns {number[]|null} [row, col], or null when unparseable
 */
function parseDot(value){
  const m=String(value).toUpperCase().trim().match(/^([A-E])\s?([1-5])$/);
  if(!m) return null;
  return [Number(m[2])-1, LETTERS.indexOf(m[1])];
}
/**
Resolve two dot coordinates to an open edge index.
Returns -1 unless the dots are horizontal/vertical neighbours and the
edge between them is still EMPTY.
@param {number} r1 - row of first dot
@param {number} c1 - col of first dot
@param {number} r2 - row of second dot
@param {number} c2 - col of second dot
@param {number[]} edges - current edge owners
@returns {number} edge index or -1
 */
function edgeFromDots(r1,c1,r2,c2,edges){
  if(!(r1>=0&&r1<DOTS&&c1>=0&&c1<DOTS&&r2>=0&&r2<DOTS&&c2>=0&&c2<DOTS)) return -1;
  if(r1===r2 && Math.abs(c1-c2)===1){
    const i=hIdx(r1,Math.min(c1,c2));
    return edges[i]===EMPTY ? i : -1;
  }
  if(c1===c2 && Math.abs(r1-r2)===1){
    const i=vIdx(Math.min(r1,r2),c1);
    return edges[i]===EMPTY ? i : -1;
  }
  return -1;
}
/**
Best-effort parse of a model/edge reply into an open edge index.
Accepts "D2-D3", "D2 to D3", "C4 D4", or objects like {a,b}, {from,to},
{edge}, {move} or {r1,c1,r2,c2}.
@param {*} value - raw reply value
@param {number[]} edges - current edge owners
@returns {number} edge index or -1
 */
function matchEdge(value,edges){
  if(value==null) return -1;
  if(typeof value==='object'){
    const o=value;
    if(o.r1!=null && o.c1!=null && o.r2!=null && o.c2!=null){
      return edgeFromDots(Number(o.r1)-1,Number(o.c1)-1,Number(o.r2)-1,Number(o.c2)-1,edges);
    }
    const a=(o.a!=null?o.a:(o.from!=null?o.from:o.start));
    const b=(o.b!=null?o.b:(o.to!=null?o.to:o.end));
    if(a==null || b==null) return -1;
    const d1=parseDot(a), d2=parseDot(b);
    if(!d1 || !d2) return -1;
    return edgeFromDots(d1[0],d1[1],d2[0],d2[1],edges);
  }
  const s=String(value).toUpperCase();
  let m=s.match(/([A-E])\s?-?\s?([1-5])\s*(?:-|–|—|TO|,|AND|\s)\s*([A-E])\s?-?\s?([1-5])/);
  let d1=null, d2=null;
  if(m){ d1=[Number(m[2])-1,LETTERS.indexOf(m[1])]; d2=[Number(m[4])-1,LETTERS.indexOf(m[3])]; }
  else{
    const all=s.match(/[A-E]\s?[1-5]/g);
    if(all && all.length>=2){ d1=parseDot(all[0]); d2=parseDot(all[1]); }
  }
  if(!d1 || !d2) return -1;
  return edgeFromDots(d1[0],d1[1],d2[0],d2[1],edges);
}
/* ===== RULES END ===== */

/* ------------------------------------------------------------------ *
 * Config (same conventions as the other aikit tools)
 * ------------------------------------------------------------------ */
/**
querySelector shorthand.
@param {string} s - CSS selector
@param {ParentNode} [r] - search root (defaults to document)
@returns {Element|null}
 */
const $=(s,r)=>(r||document).querySelector(s);
/**
querySelectorAll shorthand returning a real array.
@param {string} s - CSS selector
@param {ParentNode} [r] - search root (defaults to document)
@returns {Element[]}
 */
const $$=(s,r)=>Array.from((r||document).querySelectorAll(s));
/**
HTML-escape a value for safe interpolation into markup.
@param {*} s - value to escape (null/undefined become empty string)
@returns {string} escaped string
 */
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
/**
Promise-based delay.
@param {number} ms - milliseconds
@returns {Promise<void>} resolves after ms
 */
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

const LS_KEY='dotsnboxes-ai';
const DEFAULT_CFG={baseUrl:'',apiKey:'',model:'',temperature:0.2};
const S={cfg:Object.assign({},DEFAULT_CFG)};

/**
Persist S.cfg under LS_KEY. Silently ignores quota/serialization errors
(private mode) — the session still works without storage.
@returns {void}
 */
function saveCfg(){ try{ localStorage.setItem(LS_KEY,JSON.stringify({cfg:S.cfg})); }catch(e){} }
/**
Load S.cfg from localStorage, merged over DEFAULT_CFG.
Corrupt or missing JSON is ignored; fields keep their defaults.
@returns {void}
 */
function loadCfg(){
  let d=null;
  try{ d=JSON.parse(localStorage.getItem(LS_KEY)||'null'); }catch(e){ d=null; }
  if(d && d.cfg) S.cfg=Object.assign({},DEFAULT_CFG,d.cfg);
}
/**
Whether an AI endpoint can actually be called.
apiKey is only mandatory for api.openai.com; self-hosted gateways may be
open.
@returns {boolean}
 */
function modelReady(){
  const c=S.cfg;
  if(!String(c.baseUrl||'').trim() || !String(c.model||'').trim()) return false;
  if(c.apiKey && c.apiKey.trim()) return true;
  return !/api\.openai\.com/i.test(c.baseUrl);
}
/**
Normalize a user-pasted base URL into a .../chat/completions endpoint.
Accepts a bare host, a /vN base, or a full completions URL.
@param {string} raw - configured baseUrl
@returns {string} endpoint URL, or '' for empty input
 */
function resolveEndpoint(raw){
  let u=String(raw||'').trim().replace(/\s+/g,'');
  if(!u) return '';
  u=u.replace(/\/+$/,'');
  if(/\/chat\/completions$/i.test(u)) return u;
  if(/\/v\d+[a-z0-9]*$/i.test(u)) return u+'/chat/completions';
  return u+'/v1/chat/completions';
}
/**
OpenAI-style /models URL derived from the configured baseUrl.
@returns {string}
 */
function modelsEndpoint(){ return resolveEndpoint(S.cfg.baseUrl).replace(/\/chat\/completions$/i,'')+'/models'; }
/**
Build request headers: JSON content type plus Bearer auth when a key is set.
@param {object} cfg - settings record
@returns {object} headers map
 */
function authHeaders(cfg){
  const h={'Content-Type':'application/json'};
  if(cfg.apiKey && cfg.apiKey.trim()) h.Authorization='Bearer '+cfg.apiKey.trim();
  return h;
}
/**
Map a fetch/chat failure to a localized, user-friendly message.
fetch rejects with TypeError on network failure and AbortError on timeout.
@param {*} err - thrown error (may carry .status/.name/.message)
@returns {string}
 */
function describeFetchError(err){
  if(err && err.name==='AbortError') return t('err.timeout');
  if(err && err.status) return err.message;
  if(err instanceof TypeError) return t('err.unreachable');
  return (err && err.message) || t('err.generic');
}

/**
POST one chat-completions request and return the assistant text.
@param {Array} messages - chat message list
@param {object} [opts] - overrides: temperature, maxTokens
@returns {Promise<string>} trimmed assistant content
@throws {Error} localized message on missing endpoint, HTTP error,
non-JSON body, empty reply, or the 25s abort timeout
 */
async function chat(messages,opts){
  opts=opts||{};
  const url=resolveEndpoint(S.cfg.baseUrl);
  if(!url) throw new Error(t('err.noEndpoint'));
  const body={
    model:S.cfg.model,
    messages:messages,
    temperature: opts.temperature!=null ? opts.temperature : Number(S.cfg.temperature),
    max_tokens: opts.maxTokens || 200,
    stream:false
  };
  const ctrl=typeof AbortController!=='undefined' ? new AbortController() : null;
  const timer=ctrl ? setTimeout(function(){ ctrl.abort(); },25000) : null;
  let res;
  try{
    res=await fetch(url,{method:'POST',headers:authHeaders(S.cfg),body:JSON.stringify(body),signal:ctrl?ctrl.signal:undefined});
  }catch(err){
    if(timer) clearTimeout(timer);
    throw new Error(describeFetchError(err));
  }
  if(timer) clearTimeout(timer);
  if(!res.ok){
    let detail='';
    try{
      const txt=await res.text();
      try{
        const j=JSON.parse(txt);
        detail=(j && j.error && (j.error.message||j.error)) || j.message || '';
      }catch(e2){ detail=txt; }
    }catch(e3){}
    const err=new Error(t('err.requestFailed',{status:res.status})+(detail?': '+String(detail).slice(0,240):''));
    err.status=res.status;
    throw err;
  }
  let data;
  try{ data=await res.json(); }
  catch(e4){ throw new Error(t('err.notJson')); }
  const msg=data && data.choices && data.choices[0] && data.choices[0].message;
  let content=msg ? msg.content : '';
  if(Array.isArray(content)) content=content.map(c=>(c && (c.text||c.content)) || '').join('');
  content=String(content||'').trim();
  if(!content) throw new Error(t('err.emptyReply'));
  return content;
}

/* ------------------------------------------------------------------ *
 * Game state
 * ------------------------------------------------------------------ */
const G={
  phase:'start',       /* start | play | busy | over */
  you:'ember',         /* the human's colour: ember | tide */
  first:'you',         /* who draws the first edge */
  turn:P,
  edges:newEdges(),
  boxes:newBoxes(),
  moveNo:0,
  lastDraw:-1,
  wonBy:null,
  note:'',
  thought:'',
  stack:[],            /* snapshots taken before each human turn's first edge */
  turnMarked:false,
  busy:false
};
let aiTimer=null;

/**
Serializable copy of the mutable game fields, for undo.
@returns {object} snapshot
 */
function snapshot(){
  return {
    edges:G.edges.slice(),
    boxes:G.boxes.slice(),
    moveNo:G.moveNo,
    lastDraw:G.lastDraw,
    turn:G.turn
  };
}
/**
Overwrite G's board fields from a snapshot() result.
@param {object} s - snapshot object
@returns {void}
 */
function restore(s){
  G.edges=s.edges.slice();
  G.boxes=s.boxes.slice();
  G.moveNo=s.moveNo;
  G.lastDraw=s.lastDraw;
  G.turn=s.turn;
}
/**
Push a snapshot onto G.stack (one per human turn, see turnMarked).
@returns {void}
 */
function pushSnapshot(){ G.stack.push(snapshot()); }

/**
Map a player (P/A) to the human's chosen colour scheme.
@param {number} who - P or A
@returns {string} 'ember' or 'tide'
 */
function edgeColour(who){ return (who===P) === (G.you==='ember') ? 'ember' : 'tide'; }

/* ------------------------------------------------------------------ *
 * Rendering
 * ------------------------------------------------------------------ */
/**
SVG coordinates of an edge's endpoints (dots sit on integer grid points).
@param {number} i - edge index
@returns {number[]} [x1, y1, x2, y2]
 */
function edgeXY(i){
  const d=edgeDots(i);
  return [d[1],d[0],d[3],d[2]];
}

/**
Rebuild the SVG board: claimed boxes, open-edge guides, drawn edges,
dots, and clickable/keyboard edge hit-areas.
@returns {void} Side effect: sets #board.innerHTML.
 */
function renderBoard(){
  const out=[];
  for(let r=0;r<BN;r++) for(let c=0;c<BN;c++){
    const b=boxIdx(r,c), owner=G.boxes[b];
    if(!owner) continue;
    out.push('<rect class="'+(owner===P?'boxYou':'boxAi')+'" x="'+c+'" y="'+r+'" width="1" height="1"/>');
    out.push('<circle class="pip '+(owner===P?'you':'ai')+'" cx="'+(c+0.5)+'" cy="'+(r+0.5)+'" r="0.085"/>');
  }

  for(let i=0;i<EDGES;i++){
    if(G.edges[i]!==EMPTY) continue;
    const xy=edgeXY(i);
    out.push('<line class="guide" x1="'+xy[0]+'" y1="'+xy[1]+'" x2="'+xy[2]+'" y2="'+xy[3]+'"/>');
  }

  for(let i=0;i<EDGES;i++){
    if(G.edges[i]===EMPTY) continue;
    const xy=edgeXY(i);
    if(i===G.lastDraw) out.push('<line class="halo" x1="'+xy[0]+'" y1="'+xy[1]+'" x2="'+xy[2]+'" y2="'+xy[3]+'"/>');
    out.push('<line class="'+(G.edges[i]===P?'eYou':'eAi')+'" x1="'+xy[0]+'" y1="'+xy[1]+'" x2="'+xy[2]+'" y2="'+xy[3]+'"/>');
  }

  for(let r=0;r<DOTS;r++) for(let c=0;c<DOTS;c++){
    out.push('<circle class="dot" cx="'+c+'" cy="'+r+'" r="0.055"/>');
  }

  const open=legalEdges(G.edges);
  for(let k=0;k<open.length;k++){
    const i=open[k], xy=edgeXY(i);
    out.push('<g class="edge" data-i="'+i+'" tabindex="0" role="button" aria-label="'
      +esc(t('edge.aria',{name:edgeName(i)}))+'">'
      +'<line class="hit" x1="'+xy[0]+'" y1="'+xy[1]+'" x2="'+xy[2]+'" y2="'+xy[3]+'"/></g>');
  }

  $('#board').innerHTML=out.join('');
  $('#boardBox').classList.toggle('waiting',G.phase!=='play');
  $('#boardBox').classList.toggle('done',G.phase==='over');
}

/**
Update the turn chip/subtitle, AI note/thought line, score counters,
and undo-button state for the current phase.
@returns {void} Side effects: writes several DOM nodes.
 */
function renderStatus(){
  const dot=$('#turnDot'), chip=$('#turnChip'), sub=$('#turnSub');
  if(G.phase==='start'){
    chip.textContent=t('status.ready');
    sub.textContent=t('status.choose');
    dot.className='turnDot';
  }else if(G.phase==='busy'){
    chip.textContent=t('status.aiThinking');
    sub.textContent=t('status.move',{n:Math.min(40,G.moveNo+1)});
    dot.className='turnDot ai thinking';
  }else if(G.phase==='over'){
    const won=G.wonBy===P;
    chip.textContent=G.wonBy===0?t('status.draw'):(won?t('status.youWin'):t('status.aiWin'));
    sub.textContent=t('boardMeta.closed');
    dot.className='turnDot '+(G.wonBy===0?'':(won?'done':'bad'));
  }else{
    chip.textContent=t('status.yourMove');
    sub.textContent=t('status.move',{n:Math.min(40,G.moveNo+1)});
    dot.className='turnDot you';
  }

  const thought=$('#thought');
  if(G.note){ thought.hidden=false; thought.innerHTML='<b>AI</b>'+esc(G.note); }
  else if(G.thought){ thought.hidden=false; thought.innerHTML='<b>AI</b>'+esc(G.thought); }
  else{ thought.hidden=true; thought.textContent=''; }

  const you=boxCount(G.boxes,P), ai=boxCount(G.boxes,A);
  $('#youBoxes').textContent=String(you);
  $('#aiBoxes').textContent=String(ai);
  $('#youSmall').textContent=you+ai>=BOXES ? t('score.of',{n:you,total:BOXES}) : t('score.remaining',{n:BOXES-you-ai});
  $('#aiSmall').textContent=t('score.of',{n:ai,total:BOXES});
  $('#boardMeta').textContent=G.phase==='over'?t('boardMeta.closed'):t('boardMeta.open');
  $('#undoBtn').disabled=!G.stack.length;
  $('#undoBtn').title=t('undo.btn.title');
}

/**
Full repaint: renderBoard() + renderStatus().
@returns {void}
 */
function render(){
  renderBoard();
  renderStatus();
}

/* ------------------------------------------------------------------ *
 * Play
 * ------------------------------------------------------------------ */
/**
Attempt to draw edge i for the human.
Ignored unless it is the human's turn and the edge is open; toasts on
illegal input. Claimed boxes keep the turn; otherwise hands over to the AI.
@param {number} i - edge index
@returns {void}
 */
function humanDraw(i){
  if(G.phase!=='play' || G.turn!==P) return;
  if(!(i>=0 && i<EDGES)) return;
  if(G.edges[i]!==EMPTY){ toast(t('toast.taken')); return; }

  /* One snapshot per turn, however many boxes it chains through. */
  if(!G.turnMarked){ pushSnapshot(); G.turnMarked=true; }

  const res=drawEdge(G.edges,G.boxes,P,i);
  if(!res.drawn) return;
  G.lastDraw=i;
  G.moveNo++;
  G.note='';
  G.thought='';

  if(isComplete(G.edges)){ endGame(); return; }
  if(res.claimed.length){ toast(t('toast.box')); render(); return; }

  G.turn=A;
  beginAI();
}

/**
Switch to the AI turn: set busy state and schedule aiTurn after a short
delay so the UI paints the "AI thinking" state first.
@returns {void}
 */
function beginAI(){
  G.phase='busy';
  G.turn=A;
  G.busy=true;
  G.turnMarked=false;
  G.note='';
  render();
  clearTimeout(aiTimer);
  aiTimer=setTimeout(function(){ aiTurn(); },420);
}

/**
Run the AI's turn loop until it draws a non-scoring edge.
The model is only asked for the first edge of a claim chain — follow-up
claims are forced, so they use localMove. Falls back to localMove on any
model/endpoint failure.
@returns {Promise<void>} resolves when the turn returns to the human
 */
async function aiTurn(){
  if(G.phase!=='busy') return;
  let chain=0;

  while(true){
    let i=-1, note='';

    if(modelReady() && chain===0){
      try{
        const res=await requestModelEdge();
        if(res){ i=res.i; note=res.thought||''; }
        else{
          G.note=t('note.modelNoEdge');
          toast(t('note.modelTaken'));
        }
      }catch(err){
        G.note=t('note.endpointError',{err:describeFetchError(err)});
        toast(t('toast.endpointFail',{err:describeFetchError(err)}));
      }
    }

    if(i<0){
      if(!G.note) G.note=t('note.engineLooking');
      renderStatus();
      await sleep(20);
      i=localMove(G.edges,G.boxes,A);
    }
    if(i<0){
      const open=legalEdges(G.edges);
      i=open.length?open[0]:-1;
    }
    await sleep(chain?200:240);
    if(i<0 || G.edges[i]!==EMPTY) break;

    const res=drawEdge(G.edges,G.boxes,A,i);
    if(!res.drawn) break;
    G.lastDraw=i;
    G.moveNo++;
    if(note) G.thought=note;
    G.note='';
    if(isComplete(G.edges)){ endGame(); return; }
    render();
    if(!res.claimed.length) break;
    chain++;
    toast(t('toast.aiBox'));
  }

  G.phase='play';
  G.turn=P;
  G.busy=false;
  G.turnMarked=false;
  render();
}

/**
Populate the end-of-game dialog (kicker, headline, body, hint) from the
final box counts and winner.
@returns {void} Side effect: writes #end* elements.
 */
function fillEnd(){
  const you=boxCount(G.boxes,P), ai=boxCount(G.boxes,A);
  const wonBy=G.wonBy;
  $('#endKicker').textContent=wonBy===0?t('end.kickerDraw'):(wonBy===P?t('end.kickerYou'):t('end.kickerAI'));
  $('#endHeadline').textContent=wonBy===0?t('end.headlineDraw'):(wonBy===P?t('end.headlineYou'):t('end.headlineAI'));
  $('#endBody').textContent=wonBy===0
    ? t('end.bodyDraw',{you:you,ai:ai})
    : (wonBy===P
      ? t('end.bodyYou',{you:you,ai:ai})
      : t('end.bodyAI',{you:you,ai:ai}));
  $('#endHint').textContent=t(wonBy===0?'end.hintDraw':(wonBy===P?'end.hintGood':'end.hintBad'));
}

/**
Finalize the game once all edges are drawn: winner is whoever holds more
boxes; an exact split is a draw.
@returns {void} Side effects: sets G.phase/'over', shows #endDialog.
 */
function endGame(){
  clearTimeout(aiTimer);
  const you=boxCount(G.boxes,P), ai=boxCount(G.boxes,A);
  G.phase='over';
  G.turn=0;
  G.busy=false;
  /* Winner is whoever holds more boxes; an exact split is a draw. */
  G.wonBy=you>ai?P:(ai>you?A:0);
  render();
  fillEnd();
  $('#endDialog').hidden=false;
  $('#endClose').focus();
}

/**
Pop the last turn snapshot and rewind the board to before that human turn
(including any chained claims). Toasts when the stack is empty.
@returns {void}
 */
function undo(){
  clearTimeout(aiTimer);
  if(!G.stack.length){ toast(t('toast.nothingUndo')); return; }
  const s=G.stack.pop();
  restore(s);
  $('#endDialog').hidden=true;
  G.wonBy=null;
  G.phase='play';
  G.busy=false;
  G.turnMarked=false;
  G.note='';
  G.thought='';
  render();
  toast(t('toast.undone'));
}

/**
Mark one pick button pressed and its siblings unpressed.
@param {string} rowSel - selector of the button row container
@param {Element} btn - the clicked button
@returns {void} Side effect: toggles aria-pressed attributes.
 */
function setPick(rowSel,btn){
  $$(rowSel+' .pickBtn').forEach(function(b){ b.setAttribute('aria-pressed', b===btn?'true':'false'); });
}

/**
Reset all game state and show the start overlay.
@returns {void}
 */
function showStart(){
  clearTimeout(aiTimer);
  G.phase='start';
  G.turn=P;
  G.edges=newEdges();
  G.boxes=newBoxes();
  G.moveNo=0;
  G.lastDraw=-1;
  G.wonBy=null;
  G.note='';
  G.thought='';
  G.stack=[];
  G.turnMarked=false;
  G.busy=false;
  $('#endDialog').hidden=true;
  $('#startOverlay').hidden=false;
  $('#firstLine').textContent=t('how.firstPick')+' '+t('how.firstSuffix');
  render();
  $('#startBtn').focus();
}

/**
Read the colour/first-player pick buttons, reset the board, and begin play.
The AI moves first when "AI" is picked as first player.
@returns {void}
 */
function startGame(){
  const colour=$('#colourRow [aria-pressed="true"]');
  const first=$('#firstRow [aria-pressed="true"]');
  G.you=(colour && colour.dataset.colour)||'ember';
  G.first=(first && first.dataset.first)||'you';
  document.body.classList.toggle('tide',G.you==='tide');

  G.edges=newEdges();
  G.boxes=newBoxes();
  G.moveNo=0;
  G.lastDraw=-1;
  G.wonBy=null;
  G.note='';
  G.thought='';
  G.stack=[];
  G.turnMarked=false;
  G.phase='play';
  G.turn=P;
  $('#startOverlay').hidden=true;
  $('#firstLine').textContent=(G.first==='you'?t('first.youMove'):t('first.aiMove'))+' '+t('how.firstSuffix');

  render();
  if(G.first==='ai') beginAI();
}

/* ------------------------------------------------------------------ *
 * Asking the model
 * ------------------------------------------------------------------ */
const AI_SYSTEM=[
  'You are the second player in a game of Dots and Boxes on a 5 by 5 grid of dots, which makes 4 by 4 boxes.',
  'Dots are labelled A1 to E5: the letter is the column (A from the left) and the number is the row (1 at the top).',
  'An edge joins two neighbouring dots and is named with both, for example "B2-B3" (vertical) or "C4-D4" (horizontal).',
  'Whoever draws the fourth side of a box claims it and moves again. Most boxes when all 40 edges are drawn wins.',
  'Reply with one JSON object and nothing else: {"a":"<first dot>","b":"<second dot>","thought":"<12 words at most>"}'
].join('\n');

/**
Build the user prompt describing board state for the model.
Lists open edges, edges that close a box now, and edges that would gift
the human a box (the ones to avoid).
@returns {string} prompt text
 */
function aiPrompt(){
  const open=legalEdges(G.edges).map(edgeName);
  const mine=completingEdges(G.edges,G.boxes);
  const sweeps=[];
  for(let k=0;k<open.length;k++){
    const i=matchEdge(open[k],G.edges);
    if(i>=0 && !mine.includes(i) && handsBox(G.edges,G.boxes,i)) sweeps.push(open[k]);
  }
  return [
    'A 5 by 5 grid of dots: A1 top-left, E5 bottom-right. You are O, the human is X.',
    'Edges are named by the two dots they join, e.g. B2-B3 or C4-D4.',
    '',
    'BOXES: you '+boxCount(G.boxes,A)+', human '+boxCount(G.boxes,P)+', still open '+(BOXES-boxCount(G.boxes,A)-boxCount(G.boxes,P))+'.',
    'EDGES STILL OPEN: '+(open.join(', ')||'none'),
    'EDGES THAT CLOSE A BOX FOR YOU NOW: '+(mine.map(edgeName).join(', ')||'none'),
    'EDGES THAT WOULD GIVE THE HUMAN A BOX (avoid these): '+(sweeps.join(', ')||'none'),
    '',
    'Draw one open edge. Reply with JSON only: {"a":"<first dot>","b":"<second dot>","thought":"<12 words>"}'
  ].join('\n');
}

/**
Best-effort parse of a model reply into {edge, thought}.
Tolerates code fences and prose; accepts several JSON key spellings and
falls back to the first "A1-B2"-style pair found in the text.
@param {*} raw - raw model reply
@returns {{edge: *, thought: string}}
 */
function parseEdgeReply(raw){
  const s=String(raw||'').replace(/```(?:json)?/gi,'');
  let obj=null;
  const start=s.indexOf('{');
  if(start>=0){
    let depth=0, end=-1;
    for(let i=start;i<s.length;i++){
      if(s[i]==='{') depth++;
      else if(s[i]==='}'){ depth--; if(!depth){ end=i; break; } }
    }
    if(end>start){ try{ obj=JSON.parse(s.slice(start,end+1)); }catch(e){ obj=null; } }
  }
  let edge=null;
  if(obj){
    if(obj.a!=null && obj.b!=null) edge={a:obj.a,b:obj.b};
    else if(obj.from!=null && obj.to!=null) edge={a:obj.from,b:obj.to};
    else if(obj.edge!=null) edge=obj.edge;
    else if(obj.move!=null) edge=obj.move;
    else if(obj.r1!=null && obj.c1!=null && obj.r2!=null && obj.c2!=null) edge=obj;
  }
  const thought=(obj && (obj.thought||obj.reason||obj.why))||'';
  /* Last resort: find the first "A1-B2"-style edge pair in the prose. */
  if(edge==null){
    const m=s.match(/[A-E]\s?[1-5]\s*(?:-|–|—|to|\s)\s*[A-E]\s?[1-5]/i);
    if(m) edge=m[0];
  }
  return {edge:edge,thought:String(thought).slice(0,160)};
}

/**
Ask the model for one edge, validating every reply against legalEdges.
Up to 3 attempts; rejected replies are fed back into the message list so
the model can correct itself.
@returns {Promise<{i: number, thought: string}|null>} validated edge index,
or null when all attempts fail
 */
async function requestModelEdge(){
  const msgs=[
    {role:'system',content:AI_SYSTEM+AI_LANG_NOTE},
    {role:'user',content:aiPrompt()}
  ];
  const open=legalEdges(G.edges);
  const example=open.length?edgeName(open[0]):'A1-B1';
  /* Up to 3 attempts; every candidate is checked against legalEdges so the
     model can only ever draw a still-open edge. */
  for(let attempt=1;attempt<=3;attempt++){
    const raw=await chat(msgs,{temperature:Number(S.cfg.temperature),maxTokens:140});
    const parsed=parseEdgeReply(raw);
    const i=matchEdge(parsed.edge,G.edges);
    if(i>=0) return {i:i,thought:parsed.thought};

    G.note=t('note.attempt',{n:attempt,edge:String(parsed.edge||'none').slice(0,14)});
    renderStatus();
    msgs.push({role:'assistant',content:String(raw).slice(0,300)});
    msgs.push({role:'user',content:'That edge is already drawn or does not join two neighbouring dots, so it was refused. Reply with one open edge such as '+example+', JSON only.'});
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * Toast & settings
 * ------------------------------------------------------------------ */
let toastTimer=null;
/**
Show a transient toast message; auto-hides after ms.
@param {string} msg - message text
@param {number} [ms=2600] - visible duration
@returns {void} Side effect: writes #toast, resets its timer.
 */
function toast(msg,ms){
  const el=$('#toast');
  el.textContent=msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(function(){ el.classList.remove('show'); },ms||2600);
}

/**
Update header/settings-button state from modelReady() and S.cfg.
@returns {void} Side effects: writes several DOM nodes.
 */
function syncAiLabels(){
  const ready=modelReady();
  const name=ready ? String(S.cfg.model||'AI') : t('ai.statusLocal');
  $('#statusText').textContent=name;
  $('#statusPill').classList.toggle('on',ready);
  $('#statusPill').hidden=!ready;
  $('#settingsBtn').hidden=!ready;
  $('#connectBtn').hidden=ready;
  $('#aiBadge').textContent=ready?t('ai.badgeModel'):t('ai.badgeLocal');
  $('#aiLine').textContent=ready
    ? t('ai.lineModel',{name:name})
    : t('ai.lineLocal');
}

/**
Populate the settings form from S.cfg and show the sheet.
@returns {void}
 */
function openSettings(){
  $('#cfgUrl').value=S.cfg.baseUrl||'';
  $('#cfgKey').value=S.cfg.apiKey||'';
  $('#cfgModel').value=S.cfg.model||'';
  $('#cfgTemp').value=String(S.cfg.temperature);
  $('#cfgTempVal').textContent=Number(S.cfg.temperature).toFixed(2);
  $('#cfgResolved').textContent=resolveEndpoint(S.cfg.baseUrl)||'—';
  $('#testResult').textContent='';
  $('#testResult').className='testResult';
  $('#modelChips').hidden=true;
  $('#modelChips').innerHTML='';
  $('#cfgKey').type='password';
  $('#toggleKey').textContent=t('settings.show');
  $('#settingsSheet').hidden=false;
}
/**
Hide the settings sheet.
@returns {void}
 */
function closeSettings(){ $('#settingsSheet').hidden=true; }

/**
Read the settings form into S.cfg, persist it, refresh labels, close the
sheet, and toast whether a model endpoint is now ready.
@returns {void}
 */
function saveSettings(){
  S.cfg={
    baseUrl:$('#cfgUrl').value.trim()||DEFAULT_CFG.baseUrl,
    apiKey:$('#cfgKey').value,
    model:$('#cfgModel').value.trim()||DEFAULT_CFG.model,
    temperature:Number($('#cfgTemp').value)
  };
  saveCfg();
  syncAiLabels();
  closeSettings();
  toast(modelReady() ? t('toast.savedAI',{model:S.cfg.model}) : t('toast.savedLocal'));
}

/**
Send a trivial chat request using the form's values (not yet saved) and
report ok/fail in #testResult. Restores S.cfg afterwards.
@returns {Promise<void>}
 */
async function testConnection(){
  const btn=$('#testConn'), out=$('#testResult');
  const cfg={baseUrl:$('#cfgUrl').value.trim(),apiKey:$('#cfgKey').value,model:$('#cfgModel').value.trim(),temperature:0.2};
  if(!cfg.baseUrl || !cfg.model){
    out.textContent=t('settings.testNeedBoth');
    out.className='testResult bad';
    return;
  }
  const prev=Object.assign({},S.cfg);
  S.cfg=cfg;
  btn.disabled=true;
  out.textContent=t('settings.testing');
  out.className='testResult';
  try{
    await chat([{role:'user',content:'Reply with the single word: ready'}],{maxTokens:12,temperature:0});
    out.textContent=t('settings.connected');
    out.className='testResult ok';
  }catch(err){
    out.textContent=describeFetchError(err);
    out.className='testResult bad';
  }finally{
    S.cfg=prev;
    btn.disabled=false;
  }
}

/**
GET the endpoint's /models list with current auth and render up to 60 ids
as clickable chips that fill the model field.
@returns {Promise<void>}
 */
async function fetchModels(){
  const btn=$('#fetchModels'), box=$('#modelChips');
  btn.disabled=true;
  try{
    const res=await fetch(modelsEndpoint(),{headers:authHeaders(S.cfg)});
    if(!res.ok) throw new Error(t('err.requestFailed',{status:res.status}));
    const data=await res.json();
    const ids=(data && data.data ? data.data : []).map(function(m){ return m && m.id; }).filter(Boolean).slice(0,60);
    if(!ids.length){ toast(t('toast.noModels')); return; }
    box.innerHTML=ids.map(function(id){ return '<button type="button" data-model="'+esc(id)+'">'+esc(id)+'</button>'; }).join('');
    box.hidden=false;
    $$('#modelChips button').forEach(function(b){ b.onclick=function(){ $('#cfgModel').value=b.dataset.model; }; });
  }catch(err){
    toast(describeFetchError(err));
  }finally{
    btn.disabled=false;
  }
}

/* ------------------------------------------------------------------ *
 * Wiring & boot
 * ------------------------------------------------------------------ */
/**
Attach all DOM event handlers: board clicks/keys, buttons, dialogs,
keyboard shortcuts, settings form, and end-game buttons.
@returns {void}
 */
function wire(){
  $('#settingsBtn').onclick=openSettings;
  $('#connectBtn').onclick=openSettings;
  $('#statusPill').onclick=openSettings;
  $('#aiSettingsBtn').onclick=openSettings;
  $('#newBtn').onclick=showStart;
  $('#undoBtn').onclick=undo;
  $('#startBtn').onclick=startGame;

  $$('#colourRow .pickBtn').forEach(function(b){
    b.onclick=function(){ setPick('#colourRow',b); };
  });
  $$('#firstRow .pickBtn').forEach(function(b){
    b.onclick=function(){ setPick('#firstRow',b); };
  });

  const board=$('#board');
  board.addEventListener('click',function(ev){
    const edge=ev.target.closest('.edge');
    if(!edge) return;
    humanDraw(Number(edge.dataset.i));
  });
  board.addEventListener('keydown',function(ev){
    if(ev.key!=='Enter' && ev.key!==' ') return;
    const edge=ev.target.closest('.edge');
    if(!edge) return;
    ev.preventDefault();
    humanDraw(Number(edge.dataset.i));
  });

  document.addEventListener('keydown',function(ev){
    if(ev.key==='Escape'){
      if(!$('#settingsSheet').hidden){ closeSettings(); return; }
      if(!$('#endDialog').hidden){ $('#endDialog').hidden=true; }
      return;
    }
    const tag=(ev.target && ev.target.tagName)||'';
    if(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT') return;
    if(!$('#settingsSheet').hidden || !$('#endDialog').hidden) return;
    if(ev.key==='u'||ev.key==='U'){ undo(); ev.preventDefault(); }
  });

  $$('[data-close-settings]').forEach(function(b){ b.onclick=closeSettings; });
  $('#settingsForm').addEventListener('submit',function(ev){ ev.preventDefault(); saveSettings(); });
  $('#toggleKey').onclick=function(){
    const k=$('#cfgKey');
    k.type = k.type==='password' ? 'text' : 'password';
    $('#toggleKey').textContent = k.type==='password' ? t('settings.show') : t('settings.hide');
  };
  $('#cfgTemp').oninput=function(){ $('#cfgTempVal').textContent=Number($('#cfgTemp').value).toFixed(2); };
  $('#cfgUrl').oninput=function(){ $('#cfgResolved').textContent=resolveEndpoint($('#cfgUrl').value)||'—'; };
  $('#testConn').onclick=testConnection;
  $('#fetchModels').onclick=fetchModels;
  $('#endClose').onclick=function(){ $('#endDialog').hidden=true; };
  $('#endNew').onclick=function(){ $('#endDialog').hidden=true; showStart(); };
  $$('[data-close-end]').forEach(function(b){ b.onclick=function(){ $('#endDialog').hidden=true; }; });
}

loadCfg();
syncAiLabels();
wire();
showStart();

  /* ---------- Language selector ---------- */
  // Each language is a separate HTML file; picking one navigates to it.
  const langSelect = document.getElementById('langSelect');
  if (langSelect) {
    const langBtn = langSelect.querySelector('.lang-btn');
    const langMenu = langSelect.querySelector('.lang-menu');
    const langItems = [...langMenu.querySelectorAll('li')];
    const langFull = langBtn.querySelector('.lang-full');
    const langCode = langBtn.querySelector('.lang-code');
    const curFile = location.pathname.split('/').pop() || 'index.html';
/**
Highlight the <li> matching the current page file and sync the button
label (full name + code).
@returns {void}
 */
    const markLang = () => {
      langItems.forEach(li => {
        const on = li.dataset.value === curFile;
        li.setAttribute('aria-selected', on ? 'true' : 'false');
        if (on) { langFull.textContent = li.dataset.full; langCode.textContent = li.dataset.code; }
      });
    };
/**
Hide the language menu and reset aria-expanded.
@returns {void}
 */
    const closeLang = () => { langMenu.hidden = true; langBtn.setAttribute('aria-expanded', 'false'); };
    markLang();
    langBtn.addEventListener('click', e => {
      e.stopPropagation();
      const open = langMenu.hidden;
      langMenu.hidden = !open;
      langBtn.setAttribute('aria-expanded', String(open));
    });
    langItems.forEach(li => li.addEventListener('click', () => { location.href = li.dataset.value; }));
    document.addEventListener('click', e => { if (!langSelect.contains(e.target)) closeLang(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeLang(); });
  }

/* ---------- Share ---------- */
/**
Share the current page via navigator.share, falling back to clipboard
copy plus a toast when the API is unavailable or cancelled silently.
@returns {Promise<void>}
 */
const sharePage=async ()=>{
  const data={title:document.title,url:location.href};
  try{
    if(navigator.share){ await navigator.share(data); }
    else{
      await navigator.clipboard.writeText(location.href);
      toast(t('nav.copied'));
    }
  }catch(e){}
};
const shareBtn=document.getElementById('shareBtn');
if(shareBtn) shareBtn.addEventListener('click', sharePage);
const footShare=document.getElementById('footShare');
if(footShare) footShare.addEventListener('click', sharePage);

/* ---------- Contact dialog ---------- */
const contactSheet = document.getElementById('contactSheet');
const contactForm = document.getElementById('contactForm');
const contactStatus = document.getElementById('contactStatus');
const cfSend = document.getElementById('cfSend');
/** Hide the contact dialog. @returns {void} */
const closeContact = () => { if (contactSheet) contactSheet.hidden = true; };
document.querySelectorAll('[data-contact-open]').forEach(btn => btn.addEventListener('click', () => {
  if (!contactSheet) return;
  contactStatus.hidden = true; contactStatus.textContent = '';
  contactStatus.className = 'cStatus';
  contactSheet.hidden = false;
  const n = document.getElementById('cfName'); if (n) n.focus();
}));
document.querySelectorAll('[data-close-contact]').forEach(el => el.addEventListener('click', closeContact));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && contactSheet && !contactSheet.hidden) closeContact(); });

if (contactForm) contactForm.addEventListener('submit', async ev => {
  ev.preventDefault();
  if (cfSend.disabled) return;
/**
Show a contact-form status line styled ok/err.
@param {string} msg - status text
@param {boolean} ok - true for success styling
@returns {void}
 */
  const status = (msg, ok) => {
    contactStatus.hidden = false;
    contactStatus.textContent = msg;
    contactStatus.className = 'cStatus ' + (ok ? 'ok' : 'err');
  };
  const name = document.getElementById('cfName').value.trim();
  const email = document.getElementById('cfEmail').value.trim();
  const message = document.getElementById('cfMessage').value.trim();
  if (!name) { status(t('contact.errName'), false); return; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { status(t('contact.errEmail'), false); return; }
  if (message.length < 10) { status(t('contact.errMessage'), false); return; }
  cfSend.disabled = true;
  const sendLabel = cfSend.querySelector('span');
  const oldLabel = sendLabel ? sendLabel.textContent : '';
  if (sendLabel) sendLabel.textContent = t('contact.sending');
  try {
    const body = new URLSearchParams({
      name, email, message,
      website: document.querySelector('#contactForm [name="website"]').value || ''
    });
    const res = await fetch('https://jctansg.alwaysdata.net/contact/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok) {
      contactForm.reset();
      status(t('contact.success'), true);
      setTimeout(closeContact, 2200);
    } else {
      status(t('contact.error'), false);
    }
  } catch (e) {
    status(t('contact.error'), false);
  } finally {
    cfSend.disabled = false;
    if (sendLabel) sendLabel.textContent = oldLabel;
  }
});
