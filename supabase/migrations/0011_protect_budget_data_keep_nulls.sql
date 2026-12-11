-- Already applied to the live project (protect_budget_data_keep_nulls), right after 0010 and before any member saved.
-- Fix to 0010: restore_finance used jsonb_strip_nulls, which also removed empty (null) values INSIDE the protected data
-- (for example blank weekly tracker entries) whenever a Team member saved. The protected parts are now copied back exactly.
-- Checked on the live data: strip_finance then restore_finance gives back every project unchanged, apart from the order
-- of activity entries that share the same timestamp.
-- Run once in Supabase > SQL Editor > New query > paste > Run. Safe to run again.

create or replace function public.restore_finance(new_d jsonb, old_d jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  with
  oldp as (select p from jsonb_array_elements(case when jsonb_typeof(old_d->'people') = 'array' then old_d->'people' else '[]'::jsonb end) p),
  newp as (select p, n from jsonb_array_elements(case when jsonb_typeof(new_d->'people') = 'array' then new_d->'people' else '[]'::jsonb end) with ordinality t(p, n)),
  olda as (select e, n from jsonb_array_elements(case when jsonb_typeof(old_d->'activity') = 'array' then old_d->'activity' else '[]'::jsonb end) with ordinality t(e, n)),
  newa as (select e, n from jsonb_array_elements(case when jsonb_typeof(new_d->'activity') = 'array' then new_d->'activity' else '[]'::jsonb end) with ordinality t(e, n)),
  acts as (
    select coalesce(o.e, a.e) as e from newa a left join olda o on o.e->>'id' = a.e->>'id'
    union all
    select o.e from olda o where public.finance_entry(o.e) and not exists (select 1 from newa a where a.e->>'id' = o.e->>'id')
  ),
  kept as (select e from acts order by e->>'at' desc nulls last, e->>'id' desc limit 1000)
  select (new_d - 'reserve' - 'lines' - 'ledger' - 'team' - 'report' - 'cr' - 'baselines')
    || coalesce((select jsonb_object_agg(k, old_d->k)
                 from unnest(array['reserve', 'lines', 'ledger', 'team', 'report', 'cr', 'baselines']) k
                 where old_d ? k), '{}'::jsonb)
    || jsonb_build_object(
         'people', coalesce((select jsonb_agg(
                               case when o.p is null then n.p - 'rate'
                                    when o.p ? 'rate' then (n.p - 'rate') || jsonb_build_object('rate', o.p->'rate')
                                    else n.p - 'rate' end order by n.n)
                             from newp n left join oldp o on o.p->>'id' = n.p->>'id'), '[]'::jsonb),
         'activity', coalesce((select jsonb_agg(e order by e->>'at', e->>'id') from kept), '[]'::jsonb))
$$;
revoke execute on function public.restore_finance(jsonb, jsonb) from public, anon, authenticated;
