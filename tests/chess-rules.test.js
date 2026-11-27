import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';

test('supports both castling moves', () => {
  const chess = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  assert(chess.moves({ square:'e1' }).includes('O-O'));
  assert(chess.moves({ square:'e1' }).includes('O-O-O'));
  chess.move('O-O');
  assert.equal(chess.fen().split(' ')[0], 'r3k2r/8/8/8/8/8/8/R4RK1');
});

test('supports en passant and removes the captured pawn', () => {
  const chess = new Chess();
  for (const move of ['e4','a6','e5','d5']) chess.move(move);
  assert(chess.moves({ square:'e5' }).includes('exd6'));
  chess.move('exd6');
  assert.equal(chess.get('d5'), undefined);
});

test('supports queen promotion and underpromotion', () => {
  const chess = new Chess('7k/P7/8/8/8/8/8/7K w - - 0 1');
  chess.move({ from:'a7', to:'a8', promotion:'q' });
  assert.equal(chess.get('a8').type, 'q');
  const under = new Chess('7k/1P6/8/8/8/8/8/7K w - - 0 1');
  under.move({ from:'b7', to:'b8', promotion:'n' });
  assert.equal(under.get('b8').type, 'n');
});

test('detects checkmate', () => {
  const chess = new Chess();
  for (const move of ['f3','e5','g4','Qh4#']) chess.move(move);
  assert(chess.isCheckmate());
});

test('detects stalemate and draw', () => {
  const chess = new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
  assert(chess.isStalemate());
  assert(chess.isDraw());
});

test('detects insufficient material draw', () => {
  const chess = new Chess('7k/8/6K1/8/8/8/8/8 w - - 0 1');
  assert(chess.isInsufficientMaterial());
  assert(chess.isDraw());
});

test('detects threefold repetition', () => {
  const chess = new Chess();
  for (const move of ['Nf3','Nf6','Ng1','Ng8','Nf3','Nf6','Ng1','Ng8']) chess.move(move);
  assert(chess.isThreefoldRepetition());
  assert(chess.isDraw());
});

test('detects the fifty-move rule', () => {
  const chess = new Chess('7k/8/8/8/8/8/R7/K7 w - - 100 51');
  assert(chess.isDraw());
});

test('undo preserves earlier SAN history', () => {
  const chess = new Chess();
  chess.move('e4'); chess.move('e5'); chess.undo();
  assert.deepEqual(chess.history(), ['e4']);
  assert.equal(chess.turn(), 'b');
});
