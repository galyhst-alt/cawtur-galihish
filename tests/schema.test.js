import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('Supabase schema enforces session ownership, private ratings, one engine reply per ply, and idempotent ELO', async () => {
  const db=new PGlite();
  try {
    await db.exec(`create schema auth; create table auth.users(id uuid primary key); create role anon; create role authenticated; create role service_role; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;`);
    await db.exec(await readFile(new URL('../supabase/schema.sql',import.meta.url),'utf8'));
    const guest='a0a00000-0000-4000-8000-000000000001',other='a0a00000-0000-4000-8000-000000000002',match='b0b00000-0000-4000-8000-000000000001';
    await db.query('insert into auth.users(id) values($1)',[guest]);
    await db.query('insert into guests(id,username) values($1,$2)',[guest,'Tester']);
    await db.query('insert into auth.users(id) values($1)',[other]);
    await db.query('insert into guests(id,username) values($1,$2)',[other,'Other']);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[guest]);
    assert.equal((await db.query('select reserve_match_session($1) as ok',[match])).rows[0].ok,true);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[other]);
    assert.equal((await db.query('select reserve_match_session($1) as ok',[match])).rows[0].ok,false);
    await assert.rejects(db.query('select reserve_engine_call($1,$2)',[match,1]));
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[guest]);
    assert.equal((await db.query('select reserve_engine_call($1,$2) as ok',[match,1])).rows[0].ok,true);
    assert.equal((await db.query('select reserve_engine_call($1,$2) as ok',[match,1])).rows[0].ok,false);
    assert.equal((await db.query('select calls from engine_usage where guest_id=$1',[guest])).rows[0].calls,1);

    const submission=[match,'ai',guest,null,'white','1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#',['e4','e5','Qh5','Nc6','Bc4','Nf6','Qxf7#'],1200,1];
    await db.query('select apply_match_result($1,$2,$3,$4,$5,$6,$7,$8,$9)',submission);
    await db.query('select apply_match_result($1,$2,$3,$4,$5,$6,$7,$8,$9)',submission);
    const rating=await db.query('select rating,games,wins from player_ratings where guest_id=$1 and category=$2',[guest,'ai']);
    assert.deepEqual(rating.rows,[{rating:1212,games:1,wins:1}]);
    await assert.rejects(db.query('select apply_match_result($1,$2,$3,$4,$5,$6,$7,$8,$9)',['c0c00000-0000-4000-8000-000000000001','multiplayer',guest,'a0a00000-0000-4000-8000-000000000002','draw','',['e4'],1200,1]));

    const localMatch='d0d00000-0000-4000-8000-000000000001';
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[guest]);
    assert.equal((await db.query('select reserve_local_match_session($1,$2,$3) as ok',[localMatch,other,300])).rows[0].ok,true);
    await assert.rejects(db.query('select reserve_local_move($1,$2)',[localMatch,1]));
    const mate=['f3','e5','g4','Qh4#'];
    for(let ply=0;ply<mate.length;ply++){
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ply%2===0?guest:other]);
      assert.equal((await db.query('select reserve_local_move($1,$2) as ok',[localMatch,ply])).rows[0].ok,true);
    }
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[guest]);
    assert.equal((await db.query('select reserve_local_move($1,$2) as ok',[localMatch,0])).rows[0].ok,false);
    const localSubmission=[localMatch,'multiplayer',guest,other,'black','1. f3 e5 2. g4 Qh4#',mate,null,mate.length,300];
    const result=await db.query('select apply_match_result($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as value',localSubmission);
    assert.equal(result.rows[0].value.duplicate,false);
    const duplicate=await db.query('select apply_match_result($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as value',localSubmission);
    assert.equal(duplicate.rows[0].value.duplicate,true);
    const paired=await db.query("select guest_id,rating,games,wins,losses,draws from player_ratings where category='multiplayer' order by guest_id");
    assert.deepEqual(paired.rows,[{guest_id:guest,rating:1188,games:1,wins:0,losses:1,draws:0},{guest_id:other,rating:1212,games:1,wins:1,losses:0,draws:0}]);
    const stored=await db.query('select white_guest,black_guest,result,white_rating_delta,black_rating_delta from matches where id=$1',[localMatch]);
    assert.deepEqual(stored.rows,[{white_guest:guest,black_guest:other,result:'black',white_rating_delta:-12,black_rating_delta:12}]);

    const drawMatch='e0e00000-0000-4000-8000-000000000001';
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[guest]);
    assert.equal((await db.query('select reserve_local_match_session($1,$2,$3) as ok',[drawMatch,other,300])).rows[0].ok,true);
    const drawMoves=['Nf3','Nf6','Ng1','Ng8','Nf3','Nf6','Ng1','Ng8'];
    for(let ply=0;ply<drawMoves.length;ply++){
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ply%2===0?guest:other]);
      await db.query('select reserve_local_move($1,$2)',[drawMatch,ply]);
    }
    const drawSubmission=[drawMatch,'multiplayer',guest,other,'draw','1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8',drawMoves,null,drawMoves.length,300];
    await db.query('select apply_match_result($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',drawSubmission);
    await db.query('select apply_match_result($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',drawSubmission);
    const draws=await db.query("select guest_id,rating,games,wins,losses,draws from player_ratings where category='multiplayer' order by guest_id");
    assert.equal(draws.rows[0].games,2);assert.equal(draws.rows[0].draws,1);
    assert.equal(draws.rows[1].games,2);assert.equal(draws.rows[1].draws,1);

    await db.exec('set role anon');
    const board=await db.query("select * from get_leaderboard('ai')");
    assert.equal(board.rows.length,1);
    await assert.rejects(db.query('select * from player_ratings'));
    await db.exec('reset role; set role authenticated');
    assert.equal((await db.query('select * from guests')).rows.length,1);
    await assert.rejects(db.query("insert into player_ratings(guest_id,category) values($1,'ai')",[guest]));
    await assert.rejects(db.query('select apply_match_result($1,$2,$3,$4,$5,$6,$7,$8,$9)',submission));
  } finally { await db.close() }
});
