-- Disposable PostgreSQL only. Never connect this fixture to CPI production.
\set ON_ERROR_STOP on
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role authenticator nologin noinherit;
create schema net;
create schema app;
create table public.fixture_customer(id integer primary key, secret text);
insert into public.fixture_customer values (1,'synthetic only');
create function public.fixture_private_rpc() returns boolean language sql as $$select true$$;
revoke all on function public.fixture_private_rpc() from public;
create function app.fixture_definer() returns boolean language sql security definer set search_path=pg_catalog as $$select true$$;
create function net.fixture_network() returns boolean language sql as $$select true$$;
-- Default PUBLIC function execution is intentional, but no schema usage.
revoke all on schema app,net from public;
