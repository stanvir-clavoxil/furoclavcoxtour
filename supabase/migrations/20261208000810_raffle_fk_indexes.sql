-- Covering indexes for raffle foreign keys (Supabase performance advisor)
create index if not exists raffle_participants_employee_idx on public.raffle_participants (employee_id);
create index if not exists raffle_winners_participant_idx on public.raffle_winners (participant_id);
