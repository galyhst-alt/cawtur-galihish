import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { levels, runStockfish, signStart, startCanonical, verifySignature } from '../api/match/_runtime.js';

test('server Stockfish returns a legal move at all six AI levels and Developer strength', async () => {
  const board = new Chess();
  for (const level of ['Beginner','Easy','Medium','Hard','Expert','Maximum','Developer']) {
    const result = await runStockfish({fen:board.fen(),level});
    const played = board.move({from:result.uci.slice(0,2),to:result.uci.slice(2,4),promotion:result.uci[4]||'q'});
    assert.equal(played.san,result.san,`${level} SAN matches its UCI move`);
    assert(levels[level].skill>=0);
    board.undo();
  }
});

test('server match signatures detect altered signed fields', () => {
  process.env.CAWTUR_MOVE_SIGNING_SECRET='local-test-secret-with-at-least-thirty-two-characters';
  const session={match_id:'bdbd7235-b659-4f96-b5dd-17a8dd614957',user_id:'2b9782b4-b534-47ed-a5d3-1f3248e749fa',category:'ai',level:'Expert',player_color:'w',time_limit:600,issued_at:Date.now()};
  session.signature=signStart(session);
  assert.equal(verifySignature(startCanonical(session),session.signature),true);
  assert.equal(verifySignature(startCanonical({...session,level:'Beginner'}),session.signature),false);
});
