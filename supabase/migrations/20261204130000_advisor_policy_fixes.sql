-- Database advisor fixes (performance only; who can see or change what stays the same).
-- 1. Two policies called auth.uid() once per row; now once per query.
-- 2. Two tables had a SELECT policy that the ALL policy next to it already covers: dropped.
-- 3. Three tables had a "write" policy for ALL beside a wider "read" policy, so both
--    ran on every read. The write policy now covers insert, update and delete only,
--    with the same conditions; reading is decided by the read policy alone, as before.
-- No rows change.

alter policy card_pending_household_all on public.card_pending
  using (household_id in (select m.household_id from public.memberships m where m.user_id = (select auth.uid())))
  with check (household_id in (select m.household_id from public.memberships m where m.user_id = (select auth.uid())));
alter policy properties_insert on public.properties
  with check (household_id in (select public.my_households()) and created_by = (select auth.uid()));

drop policy if exists invites_select_own_household on public.invites;      -- covered by invites_all
drop policy if exists user_settings_select_own on public.user_settings;     -- covered by user_settings_upsert_own

drop policy if exists checkin_feelings_write on public.checkin_feelings;
drop policy if exists checkin_feelings_write_insert on public.checkin_feelings;
create policy checkin_feelings_write_insert on public.checkin_feelings as permissive for insert to authenticated with check (user_id = (select auth.uid()) and household_id in (select public.my_households()));
drop policy if exists checkin_feelings_write_update on public.checkin_feelings;
create policy checkin_feelings_write_update on public.checkin_feelings as permissive for update to authenticated using (user_id = (select auth.uid()) and household_id in (select public.my_households())) with check (user_id = (select auth.uid()) and household_id in (select public.my_households()));
drop policy if exists checkin_feelings_write_delete on public.checkin_feelings;
create policy checkin_feelings_write_delete on public.checkin_feelings as permissive for delete to authenticated using (user_id = (select auth.uid()) and household_id in (select public.my_households()));

drop policy if exists decision_votes_write on public.decision_votes;
drop policy if exists decision_votes_write_insert on public.decision_votes;
create policy decision_votes_write_insert on public.decision_votes as permissive for insert to authenticated with check (household_id in (select public.my_households()) and user_id = (select auth.uid()) and exists (select 1 from public.shared_decisions d where d.id = decision_votes.decision_id and d.household_id = decision_votes.household_id));
drop policy if exists decision_votes_write_update on public.decision_votes;
create policy decision_votes_write_update on public.decision_votes as permissive for update to authenticated using (household_id in (select public.my_households()) and user_id = (select auth.uid())) with check (household_id in (select public.my_households()) and user_id = (select auth.uid()) and exists (select 1 from public.shared_decisions d where d.id = decision_votes.decision_id and d.household_id = decision_votes.household_id));
drop policy if exists decision_votes_write_delete on public.decision_votes;
create policy decision_votes_write_delete on public.decision_votes as permissive for delete to authenticated using (household_id in (select public.my_households()) and user_id = (select auth.uid()));

drop policy if exists decision_reads_write on public.decision_reads;
drop policy if exists decision_reads_write_insert on public.decision_reads;
create policy decision_reads_write_insert on public.decision_reads as permissive for insert to authenticated with check (household_id in (select public.my_households()) and user_id = (select auth.uid()) and exists (select 1 from public.shared_decisions d where d.id = decision_reads.decision_id and d.household_id = decision_reads.household_id));
drop policy if exists decision_reads_write_update on public.decision_reads;
create policy decision_reads_write_update on public.decision_reads as permissive for update to authenticated using (household_id in (select public.my_households()) and user_id = (select auth.uid())) with check (household_id in (select public.my_households()) and user_id = (select auth.uid()) and exists (select 1 from public.shared_decisions d where d.id = decision_reads.decision_id and d.household_id = decision_reads.household_id));
drop policy if exists decision_reads_write_delete on public.decision_reads;
create policy decision_reads_write_delete on public.decision_reads as permissive for delete to authenticated using (household_id in (select public.my_households()) and user_id = (select auth.uid()));
