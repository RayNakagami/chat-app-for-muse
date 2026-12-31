-- チャットルーム機能への移行 SQL。SQL Editor で実行する。何度実行しても安全(冪等)。
-- 実行前に、Table Editor から messages を CSV でもエクスポートしておくこと。
-- 実行から新クライアントの push までの間、旧クライアントは動かない。

-- ============================================================
-- 1. バックアップ
-- ============================================================
-- messages の内容を、初回の実行時だけコピーする(2 回目以降は既存のバックアップを残す)。
create table if not exists public.messages_backup_before_rooms as
  table public.messages;

-- バックアップ表は API から見えないようにする(RLS 有効、ポリシーなし、権限を取り消す)。
alter table public.messages_backup_before_rooms enable row level security;
revoke all on table public.messages_backup_before_rooms from anon, authenticated;

-- ============================================================
-- 2. rooms テーブル
-- ============================================================
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 30),
  created_at timestamptz not null default now()
);

-- ============================================================
-- 3. messages.room_id(最初は NULL を許可して追加する)
-- ============================================================
alter table public.messages
  add column if not exists room_id uuid;

-- ============================================================
-- 4. ロビーの作成と既存メッセージの移行
-- ============================================================
-- room_id が NULL のメッセージがある場合、または部屋が 1 つもない場合に限り、
-- 「ロビー」を用意して NULL の行をその ID で更新する。
-- 2 回目以降は NULL の行も部屋もあるため、何も変更しない。
do $$
declare
  v_lobby_id uuid;
begin
  if exists (select 1 from public.messages where room_id is null)
     or not exists (select 1 from public.rooms) then

    -- すでにロビーがあればそれを使い、なければ作る(重複作成を避ける)
    select id into v_lobby_id
      from public.rooms
      where name = 'ロビー'
      order by created_at
      limit 1;

    if v_lobby_id is null then
      insert into public.rooms (name) values ('ロビー')
        returning id into v_lobby_id;
    end if;

    update public.messages
      set room_id = v_lobby_id
      where room_id is null;
  end if;
end
$$;

-- ============================================================
-- 5. NOT NULL 化と外部キー
-- ============================================================
-- 4 で NULL の行がなくなっているため、NOT NULL を設定できる(設定済みでも安全)。
alter table public.messages
  alter column room_id set not null;

-- 外部キーは、存在を確認してから追加する。削除動作は指定しない(削除機能がないため)。
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'messages_room_id_fkey'
      and conrelid = 'public.messages'::regclass
  ) then
    alter table public.messages
      add constraint messages_room_id_fkey
      foreign key (room_id) references public.rooms (id);
  end if;
end
$$;

-- ============================================================
-- 6. インデックス
-- ============================================================
-- 部屋ごとに新しい順で取得するためのインデックス。
-- 既存の messages_created_at_idx は残す。
create index if not exists messages_room_id_created_at_idx
  on public.messages (room_id, created_at desc);

-- ============================================================
-- 7. テーブルの直接アクセスを廃止する(要件 6.1, 6.2)
-- ============================================================
alter table public.rooms enable row level security;
alter table public.messages enable row level security;

-- 旧ポリシー(using (true) など)を含め、rooms と messages の既存ポリシーをすべて削除する。
-- 以後、anon / authenticated 向けのポリシーは作らない。
do $$
declare
  r record;
begin
  for r in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('rooms', 'messages')
  loop
    execute format('drop policy if exists %I on %I.%I',
                   r.policyname, r.schemaname, r.tablename);
  end loop;
end
$$;

-- テーブルの権限をすべて取り消す(旧 grant select, insert も含む)。
revoke all on table public.rooms from anon, authenticated;
revoke all on table public.messages from anon, authenticated;

-- ============================================================
-- 8. RPC 関数(要件 6.3〜6.9)
-- すべて security definer、search_path を空に固定。本文中のテーブルはスキーマ名付き。
-- エラーは固定のコード文字列(invalid_name など)で返し、クライアントが日本語に対応させる。
-- ============================================================

-- 8.1 create_room: 部屋を作り、ID を返す
create or replace function public.create_room(p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
begin
  -- 前後の空白を除いて 1〜30 文字(空白のみは不可)
  if char_length(v_name) < 1 or char_length(v_name) > 30 then
    raise exception 'invalid_name';
  end if;

  insert into public.rooms (name) values (v_name)
    returning id into v_id;
  return v_id;
end
$$;

-- 8.2 get_room: 部屋があれば名前の 1 行を返す。なければ 0 行(例外にしない)
create or replace function public.get_room(p_room_id uuid)
returns table (name text)
language sql
stable
security definer
set search_path = ''
as $$
  select r.name
  from public.rooms r
  where r.id = p_room_id;
$$;

-- 8.3 get_messages: 指定した部屋のメッセージを新しい順に返す(件数は 1〜200 に丸める)
-- 部屋 ID なしでメッセージを返す関数は作らない。
create or replace function public.get_messages(p_room_id uuid, p_limit int default 100)
returns table (id uuid, nickname text, body text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 100), 1), 200);
begin
  if p_room_id is null
     or not exists (select 1 from public.rooms r where r.id = p_room_id) then
    raise exception 'room_not_found';
  end if;

  return query
    select m.id, m.nickname, m.body, m.created_at
    from public.messages m
    where m.room_id = p_room_id
    order by m.created_at desc, m.id desc
    limit v_limit;
end
$$;

-- 8.4 send_message: 保存し、同じ処理内でチャンネル room:<部屋ID> へ配信する
-- 配信は public チャンネル(private = false)。クライアントも private: false で購読する。
create or replace function public.send_message(
  p_room_id uuid,
  p_nickname text,
  p_body text
)
returns table (id uuid, nickname text, body text, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.messages%rowtype;
begin
  if p_room_id is null
     or not exists (select 1 from public.rooms r where r.id = p_room_id) then
    raise exception 'room_not_found';
  end if;

  -- ニックネーム 1〜30 文字、本文 1〜1000 文字(テーブルの check 制約も最終的に守る)
  if p_nickname is null
     or char_length(p_nickname) < 1 or char_length(p_nickname) > 30 then
    raise exception 'invalid_nickname';
  end if;
  if p_body is null
     or char_length(p_body) < 1 or char_length(p_body) > 1000 then
    raise exception 'invalid_body';
  end if;

  insert into public.messages (room_id, nickname, body)
    values (p_room_id, p_nickname, p_body)
    returning * into v_row;

  perform realtime.send(
    jsonb_build_object(
      'id', v_row.id,
      'nickname', v_row.nickname,
      'body', v_row.body,
      'created_at', v_row.created_at
    ),
    'message',
    'room:' || p_room_id::text,
    false
  );

  return query
    select v_row.id, v_row.nickname, v_row.body, v_row.created_at;
end
$$;

-- ============================================================
-- 9. 関数の実行権限(要件 6.4)
-- PUBLIC から取り消し、anon と authenticated にだけ付与する。
-- ============================================================
revoke execute on function public.create_room(text) from public;
revoke execute on function public.get_room(uuid) from public;
revoke execute on function public.get_messages(uuid, int) from public;
revoke execute on function public.send_message(uuid, text, text) from public;

grant execute on function public.create_room(text) to anon, authenticated;
grant execute on function public.get_room(uuid) to anon, authenticated;
grant execute on function public.get_messages(uuid, int) to anon, authenticated;
grant execute on function public.send_message(uuid, text, text) to anon, authenticated;

-- ============================================================
-- 10. messages を supabase_realtime の publication から外す(要件 6.10)
-- 含まれている場合のみ実行する(何度実行しても安全)。
-- ============================================================
do $$
begin
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'messages'
  ) then
    alter publication supabase_realtime drop table public.messages;
  end if;
end
$$;

-- ============================================================
-- 11. ロビーの ID を確認する(この ID を控えて、ロビーの URL を作る)
-- ============================================================
select id, name, created_at from public.rooms order by created_at;
