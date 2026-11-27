export async function validateLocalReplay({chess,moves,attestations,session,finish,verify}){
  const byPly=new Map();
  for(const a of attestations){if(!Number.isInteger(a?.ply)||byPly.has(a.ply))return {ok:false,status:400,error:'Duplicate local move attestation'};byPly.set(a.ply,a)}
  if(byPly.size!==moves.length)return {ok:false,status:400,error:'Every move must have a server attestation'};
  let anchor=session.issued_at;
  const remaining={w:session.time_limit*1000,b:session.time_limit*1000};
  for(let ply=0;ply<moves.length;ply++){
    if(chess.isGameOver())return {ok:false,status:400,error:'Moves continue after game end'};
    const a=byPly.get(ply),san=moves[ply],side=ply%2===0?'w':'b';
    if(typeof san!=='string'||!a||a.match_id!==session.match_id||a.white_guest!==session.white_guest||a.black_guest!==session.black_guest||a.time_limit!==session.time_limit||a.ply!==ply||a.fen!==chess.fen()||a.san!==san||!Number.isSafeInteger(a.received_at)||a.received_at<anchor||a.received_at>finish.finished_at+1000)return {ok:false,status:400,error:'Missing or invalid local move attestation'};
    if(!await verify(JSON.stringify(['local-move',a.match_id,a.white_guest,a.black_guest,a.time_limit,a.ply,a.fen,a.san,a.received_at]),a.signature))return {ok:false,status:403,error:'Local move signature rejected'};
    const elapsed=a.received_at-anchor;if(elapsed>remaining[side]+1500)return {ok:false,status:400,error:'Player clock expired before this move'};
    try{const move=chess.move(san);if(move.san!==san)return {ok:false,status:400,error:'Illegal or mismatched local move'}}catch{return {ok:false,status:400,error:'Illegal local move'}}
    remaining[side]=Math.max(0,remaining[side]-Math.max(0,elapsed));anchor=a.received_at;
  }
  if(finish.finished_at<anchor||finish.fen!==chess.fen())return {ok:false,status:400,error:'Finish position or timestamp does not match replay'};
  if(finish.outcome==='complete'){
    if(!chess.isGameOver())return {ok:false,status:409,error:'Game is not complete'};
    return {ok:true,result:chess.isCheckmate()?(chess.turn()==='w'?'black':'white'):'draw'};
  }
  if(chess.isGameOver())return {ok:false,status:409,error:'A finished game cannot time out'};
  const side=chess.turn(),elapsed=finish.finished_at-anchor;
  if(elapsed<remaining[side]-1500)return {ok:false,status:400,error:'Player clock has not expired'};
  return {ok:true,result:side==='w'?'black':'white'};
}
