import { createHmac, timingSafeEqual } from 'node:crypto';

export const levels={
  Beginner:{skill:0,depth:4,ms:500,flavor:'lite-single'},Easy:{skill:4,depth:7,ms:800,flavor:'lite-single'},
  Medium:{skill:8,depth:10,ms:1100,flavor:'lite-single'},Hard:{skill:13,depth:13,ms:1600,flavor:'lite-single'},
  Expert:{skill:18,depth:16,ms:2400,flavor:'single'},Maximum:{skill:20,depth:20,ms:3500,flavor:'single'},Developer:{skill:20,depth:24,ms:5000,flavor:'single'},
};
const secret=()=>{const value=process.env.CAWTUR_MOVE_SIGNING_SECRET;if(!value||value.length<32)throw new Error('CAWTUR signing secret is not configured');return value};
const mac=canonical=>createHmac('sha256',secret()).update(canonical).digest('hex');
export const startCanonical=s=>JSON.stringify(['start',s.match_id,s.user_id,s.category,s.level,s.player_color,s.time_limit,s.issued_at]);
export const moveCanonical=a=>JSON.stringify(['move',a.match_id,a.user_id,a.category,a.level,a.player_color,a.ply,a.fen,a.uci,a.issued_at,a.completed_at]);
export const finishCanonical=a=>JSON.stringify(['finish',a.match_id,a.user_id,a.category,a.level,a.player_color,a.ply,a.fen,a.outcome,a.finished_at]);
export const localStartCanonical=s=>JSON.stringify(['local-start',s.match_id,s.white_guest,s.black_guest,s.time_limit,s.issued_at]);
export const localMoveCanonical=a=>JSON.stringify(['local-move',a.match_id,a.white_guest,a.black_guest,a.time_limit,a.ply,a.fen,a.san,a.received_at]);
export const localFinishCanonical=a=>JSON.stringify(['local-finish',a.match_id,a.white_guest,a.black_guest,a.time_limit,a.ply,a.fen,a.outcome,a.finished_at]);
export function signStart(s){return mac(startCanonical(s))}export function signMove(a){return mac(moveCanonical(a))}export function signFinish(a){return mac(finishCanonical(a))}
export function signLocalStart(s){return mac(localStartCanonical(s))}export function signLocalMove(a){return mac(localMoveCanonical(a))}export function signLocalFinish(a){return mac(localFinishCanonical(a))}
export function verifySignature(canonical,signature){try{const a=Buffer.from(mac(canonical),'hex'),b=Buffer.from(String(signature||''),'hex');return a.length===b.length&&timingSafeEqual(a,b)}catch{return false}}

export async function authenticate(request){
  const token=(request.headers.get('authorization')||'').match(/^Bearer\s+(.+)$/i)?.[1],url=process.env.SUPABASE_URL,key=process.env.SUPABASE_ANON_KEY;
  if(!token||!url||!key)return {error:'Guest session or Supabase server configuration is missing',status:401};
  const response=await fetch(`${url.replace(/\/$/,'')}/auth/v1/user`,{headers:{apikey:key,authorization:`Bearer ${token}`}});
  if(!response.ok)return {error:'Supabase guest session is invalid',status:401};const user=await response.json();if(!user?.id)return {error:'Supabase user is unavailable',status:401};return {user,token,url,key};
}
export async function authenticateToken(token){const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_ANON_KEY;if(!token||!url||!key)return {error:'Guest session or Supabase server configuration is missing',status:401};const response=await fetch(`${url.replace(/\/$/,'')}/auth/v1/user`,{headers:{apikey:key,authorization:`Bearer ${token}`}});if(!response.ok)return {error:'Supabase guest session is invalid',status:401};const user=await response.json();if(!user?.id)return {error:'Supabase user is unavailable',status:401};return {user,token,url,key}}
async function reserve(auth,fn,body){const response=await fetch(`${auth.url.replace(/\/$/,'')}/rest/v1/rpc/${fn}`,{method:'POST',headers:{apikey:auth.key,authorization:`Bearer ${auth.token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});return response.ok&&await response.json()===true}
export const reserveEngineCall=(auth,matchId,ply)=>reserve(auth,'reserve_engine_call',{p_match_id:matchId,p_ply:ply});
export const reserveMatchSession=(auth,matchId)=>reserve(auth,'reserve_ranked_match_session',{p_match_id:matchId,p_category:auth.category,p_time_limit:600});
export const reserveLocalMatch=(auth,matchId,blackGuest,timeLimit)=>reserve(auth,'reserve_local_match_session',{p_match_id:matchId,p_black_guest:blackGuest,p_time_limit:timeLimit});
export const reserveLocalMove=(auth,matchId,ply)=>reserve(auth,'reserve_local_move',{p_match_id:matchId,p_ply:ply});
export function verifySession(session,userId,matchId,category,level,playerColor){return !!session&&session.user_id===userId&&session.match_id===matchId&&session.category===category&&session.level===level&&session.player_color===playerColor&&session.time_limit===600&&verifySignature(startCanonical(session),session.signature)}
export function allowedMatch(category,level,playerColor){return (category==='developer'&&level==='Developer'&&playerColor==='w')||(category==='ai'&&Object.hasOwn(levels,level)&&level!=='Developer'&&['w','b'].includes(playerColor))}
