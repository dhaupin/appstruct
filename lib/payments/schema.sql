-- @creadev.org/payments - DDL as data. Never auto-applied.
--
-- Apply this with your own migration tool, and expect to change it: two
-- products on the same tables will want different reconciliation columns, which
-- is exactly why a library must not migrate your database on upgrade.

create table if not exists payments (
  id                text primary key,
  status            text not null,
  amount_minor      bigint not null check (amount_minor >= 0),
  currency          char(3) not null,
  refunded_minor    bigint not null default 0 check (refunded_minor >= 0),
  version           integer not null default 1,
  idempotency_key   text not null,
  provider_ref      text,
  metadata          jsonb,
  created_at        timestamptz not null,
  updated_at        timestamptz not null,
  -- A refund can never exceed its charge, enforced where the money lives.
  constraint payments_refund_within_amount check (refunded_minor <= amount_minor)
);

-- The race the idempotency key exists for: two callers, one row.
create unique index if not exists payments_idempotency_key_key on payments (idempotency_key);

create table if not exists payment_ledger (
  payment_id  text not null references payments (id),
  seq         integer not null,
  at          timestamptz not null,
  type        text not null,
  data        jsonb,
  primary key (payment_id, seq)
);

-- Append-only: no update, no delete. A ledger you can rewrite is a ledger that
-- cannot be used to prove anything.
revoke update, delete on payment_ledger from public;
