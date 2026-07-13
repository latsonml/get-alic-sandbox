-- Free tier: the no-subscription default plan now delivers real value
-- (cash flow forecasting + live integrations), so "demo" is no longer a billing
-- state. Billing plan is free | starter | pro | premium; sample-vs-live data is
-- a separate axis tracked by organizations.demo_mode.
--
-- entitlements.plan / .state are plain text columns (not the plan_id enum), and
-- subscriptions.plan stays null for free orgs — so no enum change is needed.
-- getEntitlements() recomputes and re-upserts the features jsonb on the next
-- read; this migration just relabels the existing rows and fixes the defaults.

alter table public.entitlements alter column plan set default 'free';
alter table public.entitlements alter column state set default 'free';

comment on column public.entitlements.plan is 'free | starter | pro | premium';
comment on column public.entitlements.state is 'free | active | grace | readonly';

update public.entitlements set plan = 'free' where plan = 'demo';
update public.entitlements set state = 'free' where state = 'demo';

-- onboarding_state.answers / recommended_plan are now unused (the MCA
-- questionnaire and plan-selection steps were removed). Left in place to avoid a
-- destructive change; safe to drop in a later cleanup migration.
