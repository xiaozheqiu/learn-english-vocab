-- 背单词 · Oxford 5000 —— 云端同步表（Supabase / Postgres）
--
-- 在 Supabase 控制台 SQL Editor 里整段执行一次即可。可重复执行。
--
-- 设计要点：
--   1. mastery 存「状态 + 时间」，删掉的词落成 mastered=false 的墓碑行 ——
--      否则「取消掌握」这个动作无法同步，另一台设备会把它复活。
--   2. updated_at 一律由触发器写 now()，客户端不传。手机和电脑的时钟差几分钟
--      是常态，用各自的 Date.now() 当裁判会出现「刚标的被旧数据覆盖」。
--   3. RLS 全开：anon key 是公开的（会进前端构建产物），安全性全靠这层策略。

-- word_key 是应用侧的「掌握键」，词表和短句共用这张表，两套格式并存：
--
--   词表  A1|abandon            （板块|单词，两段）
--   短句  SENT|eslfast-1|Hello.  （SENT|分片|英文原句，至少三段）
--
-- 历史版本用过 `等级|单词|词性|序号` 四段旧格式，那些行仍留在表里，
-- 合并时会被收敛成新格式；不删是因为删错了丢的是用户进度。
--
-- ## kind 是**计算列**，不是应用传上来的
--
-- 早先只能靠字符串形状猜一行是词表还是短句。短句键恰好三段、旧词表主键
-- 也至少三段，于是「是不是短句」这个判断在客户端散落了好几处，并且已经
-- 两次把整片短句进度压成一行（云端归一化、本地迁移各一次），都是静默失败。
--
-- 现在把这个答案固化进表结构：`kind` 由 word_key 推导、由数据库保证，
-- 客户端既不能写错也不会读错。用 STORED 而不是视图，是为了能直接在它上面
-- 建索引与约束。
--
-- 应用侧对应的单一判断入口是 `src/lib/masteryKey.ts` 的 `keyKind()` ——
-- 两边规则必须一致：**以 `SENT|` 开头即短句**。
create table if not exists public.mastery (
  user_id    uuid        not null references auth.users (id) on delete cascade,
  word_key   text        not null,
  kind       text        not null generated always as (
                           case when word_key like 'SENT|%' then 'sentence' else 'word' end
                         ) stored,
  mastered   boolean     not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, word_key),
  -- 只允许这两种取值。计算列的表达式已经保证了，这条是给「将来有人改表达式」时兜底
  constraint mastery_kind_check check (kind in ('word', 'sentence'))
);

/*
 * 给**已存在的表**补 kind 列。
 *
 * `create table if not exists` 在表已经存在时整段跳过，不会加列 —— 早先部署过的
 * 项目跑上面那段等于什么都没做。这条 alter 必须单独写，且要可重复执行。
 *
 * Postgres 允许对已有表 add column ... generated always as ... stored：
 * 它会当场为已有行算出值并落盘。整张表被重写一次，几百到几千行的量级无感。
 */
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'mastery'
      and column_name = 'kind'
  ) then
    alter table public.mastery
      add column kind text not null generated always as (
        case when word_key like 'SENT|%' then 'sentence' else 'word' end
      ) stored;
  end if;
end $$;

-- 约束与索引同理：分别判一次存在性，避免重复执行时报错
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'mastery_kind_check'
  ) then
    alter table public.mastery
      add constraint mastery_kind_check check (kind in ('word', 'sentence'));
  end if;
end $$;

-- 按 kind 统计/清理（「清空短句进度」这类操作）走这条索引，
-- 不必把该用户的全表读出来再过滤。
create index if not exists mastery_user_kind_idx
  on public.mastery (user_id, kind);

-- 时间戳由服务端决定
create or replace function public.touch_stamp()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists mastery_touch on public.mastery;
create trigger mastery_touch
  before insert or update on public.mastery
  for each row execute function public.touch_stamp();

-- 行级安全：每个用户只能碰自己的行
alter table public.mastery enable row level security;

drop policy if exists "own mastery" on public.mastery;
create policy "own mastery" on public.mastery
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 按用户取全量是唯一的热查询，主键已覆盖 (user_id, word_key)，
-- 单独拉 updated_at 的场景不需要额外索引。
