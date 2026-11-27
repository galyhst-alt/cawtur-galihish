import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Chess } from 'chess.js';
import { levels } from './_security.js';
export * from './_security.js';

const require=createRequire(import.meta.url);
const engineDir=path.join(path.dirname(require.resolve('stockfish')),'bin');
export function runStockfish({fen,level}){
  const config=levels[level];if(!config)return Promise.reject(new Error('Unknown engine level'));
  const file=`stockfish-19-${config.flavor}.js`,enginePath=path.join(engineDir,file);
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[enginePath],{stdio:['pipe','pipe','pipe']});let buffer='',phase='uci',settled=false;
    const timer=setTimeout(()=>finish(new Error('Stockfish calculation timed out')),18000);
    function finish(error,result){if(settled)return;settled=true;clearTimeout(timer);child.kill();error?reject(error):resolve(result)}
    child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{buffer+=chunk;let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i).trim();buffer=buffer.slice(i+1);if(phase==='uci'&&line==='uciok'){phase='ready';child.stdin.write(`setoption name Threads value 1\nsetoption name Hash value 32\nsetoption name Skill Level value ${config.skill}\nisready\n`)}else if(phase==='ready'&&line==='readyok'){phase='search';child.stdin.write(`position fen ${fen}\ngo depth ${config.depth} movetime ${config.ms}\n`)}else if(phase==='search'&&line.startsWith('bestmove ')){const uci=line.split(/\s+/)[1];if(!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci))return finish(new Error('Stockfish returned an invalid UCI move'));const check=new Chess(fen);let move;try{move=check.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]||'q'})}catch{return finish(new Error('Stockfish returned an illegal move'))}finish(null,{uci,san:move.san})}}});
    child.stderr.on('data',()=>{});child.on('error',error=>finish(error));child.on('exit',code=>{if(!settled&&code!==0)finish(new Error(`Stockfish exited with status ${code}`))});child.stdin.write('uci\n');
  });
}
