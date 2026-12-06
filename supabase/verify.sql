-- 一次性验收：确认 schema 真的建好、且策略与触发器都在位。
-- 跑法：./scripts/db.sh -f supabase/verify.sql
--
-- 每条查询都设计成「有问题时能看出来」，不靠人眼比对。

\echo '=== 1. 表是否存在 ==='
select tablename,
       case when rowsecurity then 'RLS 已开启' else '!!! RLS 未开启，anon key 谁拿到都能读写 !!!' end as rls
from pg_tables
where schemaname = 'public' and tablename = 'mastery';

\echo ''
\echo '=== 2. 列定义 ==='
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public' and table_name = 'mastery'
order by ordinal_position;

\echo ''
\echo '=== 3. RLS 策略（应当有 1 条 own mastery，cmd=ALL）==='
select policyname, cmd, qual, with_check
from pg_policies
where schemaname = 'public' and tablename = 'mastery';

\echo ''
\echo '=== 4. 时间戳触发器（应当有 1 条 mastery_touch）==='
select tgname, pg_get_triggerdef(t.oid) as definition
from pg_trigger t
where t.tgrelid = 'public.mastery'::regclass and not t.tgisinternal;

\echo ''
\echo '=== 5. 触发器真的会覆盖 updated_at 吗（实测一次）==='
/*
 * 种行前要先有一个 user：mastery.user_id 有外键指向 auth.users。
 * 早先这里直接用一个全零 uuid，在真库上必然报 23503 外键错误 ——
 * 而那段包在 begin/rollback 里，于是后两步被「transaction aborted」连带打挂，
 * 整份验收看起来全是红叉。
 *
 * 用一个临时用户，最后随 rollback 一起消失。
 */
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-000000000000')
on conflict (id) do nothing;
insert into public.mastery (user_id, word_key, mastered, updated_at)
values ('00000000-0000-0000-0000-000000000000', '__verify__', true, '2000-01-01T00:00:00Z')
on conflict (user_id, word_key) do update set updated_at = '2000-01-01T00:00:00Z';
update public.mastery set mastered = false
where user_id = '00000000-0000-0000-0000-000000000000' and word_key = '__verify__';
select updated_at > '2001-01-01T00:00:00Z' as trigger_works, updated_at
from public.mastery
where user_id = '00000000-0000-0000-0000-000000000000' and word_key = '__verify__';
rollback;

\echo ''
\echo '=== 6. kind 计算列（应当是 generated，且短句行标 sentence）==='
select column_name, is_generated, generation_expression
from information_schema.columns
where table_schema = 'public' and table_name = 'mastery' and column_name = 'kind';

\echo ''
\echo '=== 7. kind 推导是否正确（种两行实测，rollback）==='
begin;
-- 同样要先有 user，理由见第 5 步
insert into auth.users (id) values ('00000000-0000-0000-0000-000000000000')
on conflict (id) do nothing;
insert into public.mastery (user_id, word_key, mastered) values
  ('00000000-0000-0000-0000-000000000000', 'A1|about', true),
  ('00000000-0000-0000-0000-000000000000', 'SENT|eslfast-1|Hello.', true),
  ('00000000-0000-0000-0000-000000000000', 'A1|arm|n.', true)   -- 旧格式：仍是 word
on conflict (user_id, word_key) do nothing;
select word_key, kind,
       case
         when word_key like 'SENT|%' and kind <> 'sentence' then '!!! 短句被标成 word !!!'
         when word_key not like 'SENT|%' and kind <> 'word' then '!!! 词表被标成 sentence !!!'
         else 'ok'
       end as verdict
from public.mastery
where user_id = '00000000-0000-0000-0000-000000000000' and word_key in ('A1|about','SENT|eslfast-1|Hello.','A1|arm|n.')
order by word_key;
rollback;

\echo ''
\echo '=== 8. 当前数据量（按 kind 分组）==='
select kind, count(*) as rows from public.mastery group by kind order by kind;
