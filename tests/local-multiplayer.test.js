import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { validateLocalReplay } from '../supabase/functions/_shared/local-match.js';

const uuidWhite='a0a00000-0000-4000-8000-000000000001',uuidBlack='a0a00000-0000-4000-8000-000000000002';
async function replay(moves,outcome,{timeLimit=300,delays=[],finishDelay=0}={}){
  const session={match_id:'b0b00000-0000-4000-8000-000000000001',white_guest:uuidWhite,black_guest:uuidBlack,time_limit:timeLimit,issued_at:100000};
  const chess=new Chess(),attestations=[];let received=session.issued_at;
  for(let ply=0;ply<moves.length;ply++){
    received+=delays[ply]??1000;
    attestations.push({match_id:session.match_id,white_guest:uuidWhite,black_guest:uuidBlack,time_limit:timeLimit,ply,fen:chess.fen(),san:moves[ply],received_at:received,signature:'test'});
    chess.move(moves[ply]);
  }
  const finish={match_id:session.match_id,white_guest:uuidWhite,black_guest:uuidBlack,time_limit:timeLimit,ply:moves.length,fen:chess.fen(),outcome,finished_at:received+finishDelay,signature:'test'};
  const result=await validateLocalReplay({chess:new Chess(),moves,attestations,session,finish,verify:async()=>true});
  return {result,finish,session,moves,attestations};
}

test('two-player replay derives checkmate winner and draw from legal board state',async()=>{
  const mate=await replay(['f3','e5','g4','Qh4#'],'complete');
  assert.deepEqual(mate.result,{ok:true,result:'black'});
  const draw=await replay(['Nf3','Nf6','Ng1','Ng8','Nf3','Nf6','Ng1','Ng8'],'complete');
  assert.deepEqual(draw.result,{ok:true,result:'draw'});
});

test('timeout awards the other side and rejects an early timeout',async()=>{
  const timeout=await replay([],'timeout',{finishDelay:300000});
  assert.deepEqual(timeout.result,{ok:true,result:'black'});
  const early=await replay([],'timeout',{finishDelay:1000});
  assert.equal(early.result.ok,false);assert.match(early.result.error,/has not expired/);
  const blackTimesOut=await replay(['e4'],'timeout',{delays:[200000],finishDelay:300000});
  assert.deepEqual(blackTimesOut.result,{ok:true,result:'white'});
});

test('local validator rejects illegal moves, missing claims, and tampered attestation',async()=>{
  const setup=await replay(['e4'],'timeout',{finishDelay:300000});
  const illegal=await validateLocalReplay({...setup,chess:new Chess(),moves:['e5'],verify:async()=>true});
  assert.equal(illegal.ok,false);
  const missing=await validateLocalReplay({...setup,chess:new Chess(),attestations:[],verify:async()=>true});
  assert.equal(missing.ok,false);assert.match(missing.error,/Every move/);
  const rejected=await validateLocalReplay({...setup,chess:new Chess(),verify:async()=>false});
  assert.equal(rejected.status,403);
});
