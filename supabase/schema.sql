-- チャットルーム機能つきチャットアプリの最終スキーマ(新規プロジェクト用)。
-- SQL Editor で何度実行しても安全(冪等)。
-- 既存プロジェクト(ルーム機能の導入前)は、このファイルではなく migration-chat-rooms.sql を実行する。
-- supabase/migration-chat-rooms.sql を実行した後の状態と同じ定義にしてある。

-- ============================================================
-- 1. テーブル
-- ============================================================
-- 部屋テーブル
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 30),
  created_at timestamptz not null default now()
);

-- メッセージテーブル。room_id は必須で、rooms への外部キー(削除動作は指定しない)。
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  nickname text not null check (char_length(nickname) between 1 and 30),
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  room_id uuid not null,
  constraint messages_room_id_fkey foreign key (room_id) references public.rooms (id)
);

-- ============================================================
-- 2. インデックス
-- ============================================================
-- 新しい順の取得用インデックス
create index if not exists messages_created_at_idx
  on public.messages (created_at desc);

-- 部屋ごとに新しい順で取得するためのインデックス
create index if not exists messages_room_id_created_at_idx
  on public.messages (room_id, created_at desc);

-- ============================================================
-- 3. テーブルの直接アクセスを禁止する
-- ============================================================
-- RLS を有効にし、anon / authenticated 向けのポリシーは作らない。
-- テーブル権限(GRANT)も付与しない。読み書きは下の RPC 関数だけを通す。
alter table public.rooms enable row level security;
alter table public.messages enable row level security;

-- 既存のポリシーがあれば削除する(再実行時や、手動で作られたポリシーへの備え)。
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

-- テーブルの権限をすべて取り消す
revoke all on table public.rooms from anon, authenticated;
revoke all on table public.messages from anon, authenticated;

-- RPC を呼ぶために、スキーマの使用権限だけは付与する(冪等)
grant usage on schema public to anon, authenticated;

-- ============================================================
-- 4. RPC 関数
-- すべて security definer、search_path を空に固定。本文中のテーブルはスキーマ名付き。
-- エラーは固定のコード文字列(invalid_name など)で返し、クライアントが日本語に対応させる。
-- ============================================================

-- 4.1 create_room: 部屋を作り、ID を返す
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

-- 4.2 get_room: 部屋があれば名前の 1 行を返す。なければ 0 行(例外にしない)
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

-- 4.3 get_messages: 指定した部屋のメッセージを新しい順に返す(件数は 1〜200 に丸める)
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

-- 4.4 send_message: 保存し、同じ処理内でチャンネル room:<部屋ID> へ配信する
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
-- 5. 関数の実行権限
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
-- 6. Realtime
-- messages は supabase_realtime の publication に入れない(配信は send_message 内の
-- realtime.send で行う)。含まれている場合のみ外す(何度実行しても安全)。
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
