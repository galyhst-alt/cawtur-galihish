import { authenticate, authenticateToken, reserveLocalMatch, signLocalStart } from './_security.js';

export async function POST(request){
  try{
    const white=await authenticate(request);if(white.error)return Response.json({error:white.error},{status:white.status});
    const body=await request.json(),matchId=body.match_id,timeLimit=body.time_limit;
    const black=await authenticateToken(body.player2_token);
    if(black.error)return Response.json({error:'Player 2 guest authentication is required'},{status:black.status});
    if(!/^[0-9a-f-]{36}$/i.test(matchId||'')||white.user.id===black.user.id||![300,600,900].includes(timeLimit))return Response.json({error:'Invalid local match setup'},{status:400});
    if(!await reserveLocalMatch(white,matchId,black.user.id,timeLimit))return Response.json({error:'Match ID is already used or session limit reached'},{status:409});
    const session={match_id:matchId,white_guest:white.user.id,black_guest:black.user.id,time_limit:timeLimit,issued_at:Date.now()};
    session.signature=signLocalStart(session);
    return Response.json({session});
  }catch(error){console.error('local match start failed',error);return Response.json({error:'Secure local match setup is unavailable'},{status:503})}
}
