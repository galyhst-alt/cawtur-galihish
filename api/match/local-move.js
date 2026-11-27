import { Chess } from 'chess.js';
import { authenticate, localStartCanonical, reserveLocalMove, signLocalMove, verifySignature } from './_security.js';

export async function POST(request){
  try{
    const auth=await authenticate(request);if(auth.error)return Response.json({error:auth.error},{status:auth.status});
    const {session,fen,ply,san}=await request.json();
    if(!session||!verifySignature(localStartCanonical(session),session.signature)||!Number.isInteger(ply)||ply<0||ply>399||typeof fen!=='string'||fen.length>200||typeof san!=='string'||san.length>20)return Response.json({error:'Invalid signed move request'},{status:400});
    const expected=ply%2===0?session.white_guest:session.black_guest;if(auth.user.id!==expected)return Response.json({error:'This guest does not own the current turn'},{status:403});
    const chess=new Chess(fen);if(chess.isGameOver()||chess.turn()!==(ply%2===0?'w':'b'))return Response.json({error:'Move is not valid in this position'},{status:409});
    const move=chess.move(san);if(!move)return Response.json({error:'Illegal move'},{status:400});
    const receivedAt=Date.now();
    if(!await reserveLocalMove(auth,session.match_id,ply))return Response.json({error:'Move already claimed or daily request limit reached'},{status:409});
    const attestation={match_id:session.match_id,white_guest:session.white_guest,black_guest:session.black_guest,time_limit:session.time_limit,ply,fen,san:move.san,received_at:receivedAt};
    attestation.signature=signLocalMove(attestation);
    return Response.json({attestation});
  }catch(error){console.error('local move attestation failed',error);return Response.json({error:'Local move could not be validated'},{status:400})}
}
