import { allowedMatch, authenticate, reserveMatchSession, signStart } from './_security.js';

export async function POST(request){
  try{
    const auth=await authenticate(request);if(auth.error)return Response.json({error:auth.error},{status:auth.status});
    const body=await request.json();const matchId=body.match_id;
    if(!/^[0-9a-f-]{36}$/i.test(matchId||'')||!allowedMatch(body.category,body.level,body.player_color))return Response.json({error:'Invalid match setup'},{status:400});
    auth.category=body.category;
    if(!await reserveMatchSession(auth,matchId))return Response.json({error:'Match ID is already used or the daily session limit was reached'},{status:409});
    const session={match_id:matchId,user_id:auth.user.id,category:body.category,level:body.level,player_color:body.player_color,time_limit:600,issued_at:Date.now()};
    session.signature=signStart(session);
    return Response.json({session});
  }catch(error){console.error('match start failed',error);return Response.json({error:'Secure match setup is unavailable'},{status:503})}
}
