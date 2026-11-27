import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { Chess } from 'npm:chess.js@1.4.0';
import { validateLocalReplay } from '../_shared/local-match.js';

const cors={ 'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS' };
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
const canonical=(values:unknown[])=>JSON.stringify(values);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const constantEqual=(a:Uint8Array,b:Uint8Array)=>a.length===b.length&&a.reduce((x,v,i)=>x|(v^b[i]),0)===0;
async function verify(canonicalText:string,signature:string,secret:string){
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const expected=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(canonicalText)));
  if(!/^[a-f0-9]{64}$/i.test(signature))return false;
  return constantEqual(expected,Uint8Array.from(signature.match(/.{2}/g)!,x=>parseInt(x,16)));
}
function expectedResult(chess:Chess){return chess.isCheckmate()?(chess.turn()==='w'?'black':'white'):'draw'}

Deno.serve(async(req)=>{
  if(req.method==='OPTIONS')return new Response('ok',{headers:cors});
  if(req.method!=='POST')return json({error:'POST required'},405);
  const url=Deno.env.get('SUPABASE_URL'),serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),signingSecret=Deno.env.get('CAWTUR_MOVE_SIGNING_SECRET');
  if(!url||!serviceKey||!signingSecret||signingSecret.length<32)return json({error:'Server configuration incomplete'},500);
  try{
    const token=(req.headers.get('authorization')||'').match(/^Bearer\s+(.+)$/i)?.[1];if(!token)return json({error:'Authentication required'},401);
    const authClient=createClient(url,Deno.env.get('SUPABASE_ANON_KEY')||'',{auth:{persistSession:false}});
    const {data:{user},error:authError}=await authClient.auth.getUser(token);if(authError||!user)return json({error:'Invalid guest session'},401);
    const b=await req.json(),s=b.session,r=b.finish_receipt;
    if(s?.category==='multiplayer'){
      if(!uuid(b.match_id)||b.match_id!==s.match_id||b.guest_id!==user.id||s.white_guest!==user.id||!uuid(s.black_guest)||s.black_guest===s.white_guest||![300,600,900].includes(s.time_limit)||!Array.isArray(b.moves)||b.moves.length>400||!Array.isArray(b.attestations))return json({error:'Invalid local match submission'},400);
      if(!Number.isSafeInteger(s.issued_at)||Date.now()-s.issued_at>86400000||s.issued_at>Date.now()+5000)return json({error:'Local match session expired'},403);
      if(!await verify(canonical(['local-start',s.match_id,s.white_guest,s.black_guest,s.time_limit,s.issued_at]),s.signature,signingSecret))return json({error:'Invalid local session signature'},403);
      if(r?.match_id!==s.match_id||r?.white_guest!==s.white_guest||r?.black_guest!==s.black_guest||r?.time_limit!==s.time_limit||!Number.isSafeInteger(r?.finished_at)||r.finished_at<s.issued_at||r.finished_at>Date.now()+5000||!['complete','timeout'].includes(r.outcome)||r.ply!==b.moves.length)return json({error:'Invalid local finish receipt'},400);
      if(!await verify(canonical(['local-finish',r.match_id,r.white_guest,r.black_guest,r.time_limit,r.ply,r.fen,r.outcome,r.finished_at]),r.signature,signingSecret))return json({error:'Invalid local finish signature'},403);
      const chess=new Chess();
      const validation=await validateLocalReplay({chess,moves:b.moves,attestations:b.attestations,session:s,finish:r,verify:(text,signature)=>verify(text,signature,signingSecret)});
      if(!validation.ok)return json({error:validation.error},validation.status);
      const derived=validation.result;
      const db=createClient(url,serviceKey,{auth:{persistSession:false}});
      const {data,error}=await db.rpc('apply_match_result',{p_match_id:s.match_id,p_category:'multiplayer',p_white_guest:s.white_guest,p_black_guest:s.black_guest,p_result:derived,p_pgn:chess.pgn(),p_san_moves:b.moves,p_bot_rating:null,p_engine_moves:b.attestations.length,p_time_limit:s.time_limit});
      if(error)throw error;
      return json({ok:true,...data});
    }
    if(!uuid(b.match_id)||b.guest_id!==user.id||b.match_id!==s?.match_id||s?.user_id!==user.id||!['ai','developer'].includes(s?.category)||!Array.isArray(b.moves)||b.moves.length>400||!Array.isArray(b.attestations))return json({error:'Invalid submission'},400);
    if(s.time_limit!==600||!Number.isSafeInteger(s.issued_at)||Date.now()-s.issued_at>86400000||s.issued_at>Date.now()+5000)return json({error:'Match session expired'},403);
    if(!((s.category==='developer'&&s.level==='Developer'&&s.player_color==='w')||(s.category==='ai'&&['Beginner','Easy','Medium','Hard','Expert','Maximum'].includes(s.level)&&['w','b'].includes(s.player_color))))return json({error:'Invalid match configuration'},400);
    if(!await verify(canonical(['start',s.match_id,s.user_id,s.category,s.level,s.player_color,s.time_limit,s.issued_at]),s.signature,signingSecret))return json({error:'Invalid server match signature'},403);
    if(r?.match_id!==s.match_id||r?.user_id!==user.id||r?.category!==s.category||r?.level!==s.level||r?.player_color!==s.player_color||!Number.isSafeInteger(r?.finished_at)||r.finished_at<s.issued_at||r.finished_at>Date.now()+5000||!['complete','timeout'].includes(r.outcome))return json({error:'Invalid finish receipt'},400);
    if(!await verify(canonical(['finish',r.match_id,r.user_id,r.category,r.level,r.player_color,r.ply,r.fen,r.outcome,r.finished_at]),r.signature,signingSecret))return json({error:'Invalid finish signature'},403);
    const chess=new Chess(),player=s.player_color as 'w'|'b',attestations=new Map<number,any>();
    for(const a of b.attestations){if(!Number.isInteger(a?.ply)||attestations.has(a.ply))return json({error:'Duplicate engine attestation'},400);attestations.set(a.ply,a)}
    let anchor=s.issued_at,remaining=600000,firstEngine=player==='b';
    for(let ply=0;ply<b.moves.length;ply++){
      if(chess.isGameOver())return json({error:'Moves continue after game end'},400);
      const san=b.moves[ply];if(typeof san!=='string')return json({error:'Invalid move'},400);
      if(chess.turn()===player){if(attestations.has(ply))return json({error:'Unexpected engine move attestation'},400);try{chess.move(san)}catch{return json({error:'Illegal player move'},400)}}
      else{
        const a=attestations.get(ply);if(!a||a.match_id!==s.match_id||a.user_id!==user.id||a.category!==s.category||a.level!==s.level||a.player_color!==player||a.fen!==chess.fen()||typeof a.uci!=='string'||!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(a.uci)||!Number.isSafeInteger(a.issued_at)||!Number.isSafeInteger(a.completed_at)||a.completed_at-a.issued_at>30000||a.completed_at<a.issued_at||a.completed_at>r.finished_at+1500)return json({error:'Missing or invalid engine attestation'},400);
        if(!await verify(canonical(['move',a.match_id,a.user_id,a.category,a.level,a.player_color,a.ply,a.fen,a.uci,a.issued_at,a.completed_at]),a.signature,signingSecret))return json({error:'Engine move signature rejected'},403);
        if(!firstEngine){const elapsed=a.issued_at-anchor;if(elapsed< -1500||elapsed>remaining+1500)return json({error:'Player clock expired before the engine move'},400);remaining-=Math.max(0,elapsed)}
        const engineMove=chess.move({from:a.uci.slice(0,2),to:a.uci.slice(2,4),promotion:a.uci[4]||'q'});if(engineMove.san!==san)return json({error:'Engine move does not match recorded game'},400);
        firstEngine=false;anchor=a.completed_at;
      }
    }
    if(attestations.size!==[...attestations.keys()].filter(p=>p<b.moves.length).length||r.ply!==b.moves.length||r.fen!==chess.fen())return json({error:'Finish position does not match replay'},400);
    let derived:string;
    if(r.outcome==='complete'){
      if(!chess.isGameOver())return json({error:'Game is not complete'},409);
      derived=expectedResult(chess);
      const finalPly=b.moves.length-1,finalMoveByPlayer=finalPly>=0&&((finalPly%2===0&&player==='w')||(finalPly%2===1&&player==='b'));
      if(finalMoveByPlayer&&r.finished_at-anchor>remaining+1500)return json({error:'Player clock expired before the terminal move'},400);
    }else{
      if(chess.isGameOver()||chess.turn()!==player)return json({error:'Timeout is not valid in this position'},409);
      const elapsed=r.finished_at-anchor;if(elapsed<remaining-1500)return json({error:'Player clock has not expired'},400);
      derived=player==='w'?'black':'white';
    }
    const pgn=chess.pgn(),db=createClient(url,serviceKey,{auth:{persistSession:false}});
    const {data,error}=await db.rpc('apply_match_result',{p_match_id:s.match_id,p_category:s.category,p_white_guest:player==='w'?user.id:null,p_black_guest:player==='b'?user.id:null,p_result:derived,p_pgn:pgn,p_san_moves:b.moves,p_bot_rating:s.category==='developer'?2500:1200,p_engine_moves:b.attestations.length,p_time_limit:s.time_limit});
    if(error)throw error;
    return json({ok:true,...data});
  }catch(error){console.error(error);return json({error:'Could not validate or record this match'},500)}
});
