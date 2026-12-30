-- チャットアプリ用スキーマ。SQL Editor で何度実行しても安全(冪等)。

-- メッセージテーブル
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  nickname text not null check (char_length(nickname) between 1 and 30),
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);

-- 新しい順の取得用インデックス
create index if not exists messages_created_at_idx
  on public.messages (created_at desc);

-- Row Level Security を有効化
alter table public.messages enable row level security;

-- テーブル権限の付与。RLS ポリシーは「行の絞り込み」しかしないため、
-- ロール自体にもテーブルへの権限(GRANT)が必要。無いと 42501(insufficient_privilege)で 401 になる。
-- UPDATE / DELETE は意図的に付与しない。GRANT は何度実行しても安全(冪等)。
grant usage on schema public to anon, authenticated;
grant select, insert on table public.messages to anon, authenticated;

-- 注意: ログインがないため(要件1.4で決定)、URL と anon key を知っていれば
-- 誰でも読み書きできる。文字数チェック(nickname 1〜30、body 1〜1000)以外の制限はない。
-- 許可するのは SELECT と INSERT のみ。UPDATE / DELETE のポリシーは作らない(=拒否)。
drop policy if exists "messages_select_all" on public.messages;
create policy "messages_select_all"
  on public.messages for select
  to anon, authenticated
  using (true);

drop policy if exists "messages_insert_all" on public.messages;
create policy "messages_insert_all"
  on public.messages for insert
  to anon, authenticated
  with check (true);

-- Realtime の配信対象に追加(すでに追加済みならスキップ)
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end
$$;
