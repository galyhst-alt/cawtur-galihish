import { Chess } from 'chess.js';
import { allowedMatch, authenticate, reserveEngineCall, runStockfish, signMove, verifySession } from './_runtime.js';

export async function POST(request){
  try{
    const auth=await authenticate(request);if(auth.error)return Response.json({error:auth.error},{status:auth.status});
    const body=await request.json(),{session,fen,ply}=body;
    if(!allowedMatch(session?.category,session?.level,session?.player_color)||!verifySession(session,auth.user.id,session.match_id,session.category,session.level,session.player_color)||typeof fen!=='string'||fen.length>200||!Number.isInteger(ply)||ply<0||ply>400)return Response.json({error:'Invalid engine request'},{status:400});
    const humanColor=session.player_color,engineColor=humanColor==='w'?'b':'w';let chess;try{chess=new Chess(fen)}catch{return Response.json({error:'Invalid chess position'},{status:400})}
    if(chess.isGameOver()||chess.turn()!==engineColor)return Response.json({error:'The signed engine is not to move in this position'},{status:409});
    if(!await reserveEngineCall(auth,session.match_id,ply))return Response.json({error:'Engine position already claimed or daily request limit reached'},{status:429});
    const issuedAt=Date.now(),result=await runStockfish({fen,level:session.level});const completedAt=Date.now();
    const attestation={match_id:session.match_id,user_id:auth.user.id,category:session.category,level:session.level,player_color:session.player_color,ply,fen,uci:result.uci,issued_at:issuedAt,completed_at:completedAt};
    attestation.signature=signMove(attestation);
    return Response.json({uci:result.uci,san:result.san,attestation});
  }catch(error){console.error('signed engine move failed',error);return Response.json({error:'Trusted Stockfish is unavailable'},{status:503})}
}
