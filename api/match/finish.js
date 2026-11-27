import { allowedMatch, authenticate, signFinish, verifySession } from './_security.js';
import { Chess } from 'chess.js';

export async function POST(request){
  try{
    const auth=await authenticate(request);if(auth.error)return Response.json({error:auth.error},{status:auth.status});
    const body=await request.json(),{session,fen,ply,outcome}=body;
    if(!allowedMatch(session?.category,session?.level,session?.player_color)||!verifySession(session,auth.user.id,session.match_id,session.category,session.level,session.player_color)||typeof fen!=='string'||fen.length>200||!Number.isInteger(ply)||ply<0||ply>400||!['complete','timeout'].includes(outcome))return Response.json({error:'Invalid match finish request'},{status:400});
    const chess=new Chess(fen);
    if(outcome==='complete'&&!chess.isGameOver())return Response.json({error:'Position is not a finished game'},{status:409});
    if(outcome==='timeout'&&(chess.isGameOver()||chess.turn()!==session.player_color))return Response.json({error:'This position cannot be a player timeout'},{status:409});
    const receipt={match_id:session.match_id,user_id:auth.user.id,category:session.category,level:session.level,player_color:session.player_color,ply,fen,outcome,finished_at:Date.now()};
    receipt.signature=signFinish(receipt);
    return Response.json({receipt});
  }catch(error){console.error('match finish receipt failed',error);return Response.json({error:'Match result could not be sealed'},{status:503})}
}
