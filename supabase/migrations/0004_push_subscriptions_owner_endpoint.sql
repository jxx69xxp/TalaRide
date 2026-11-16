-- Two accounts on one browser share an endpoint: unique per owner, not globally.
alter table push_subscriptions drop constraint push_subscriptions_endpoint_key;
alter table push_subscriptions add constraint push_subscriptions_owner_endpoint_key unique (owner_id, endpoint);
