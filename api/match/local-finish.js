import { Chess } from 'chess.js';
import { authenticate, localStartCanonical, signLocalFinish, verifySignature } from './_security.js';

export async function POST(request){
  try{
    const auth=await authenticate(request);if(auth.error)return Response.json({error:auth.error},{status:auth.status});
    const {session,fen,ply,outcome}=await request.json();
    if(!session||!verifySignature(localStartCanonical(session),session.signature)||auth.user.id!==session.white_guest||typeof fen!=='string'||fen.length>200||!Number.isInteger(ply)||ply<0||ply>400||!['complete','timeout'].includes(outcome))return Response.json({error:'Invalid local match finish request'},{status:400});
    const chess=new Chess(fen);if(outcome==='complete'&&!chess.isGameOver())return Response.json({error:'Position is not finished'},{status:409});
    if(outcome==='timeout'&&(chess.isGameOver()||chess.turn()!=='w'&&chess.turn()!=='b'))return Response.json({error:'Timeout position invalid'},{status:409});
    const receipt={match_id:session.match_id,white_guest:session.white_guest,black_guest:session.black_guest,time_limit:session.time_limit,ply,fen,outcome,finished_at:Date.now()};
    receipt.signature=signLocalFinish(receipt);return Response.json({receipt});
  }catch(error){console.error('local finish receipt failed',error);return Response.json({error:'Local match result could not be sealed'},{status:503})}
}
