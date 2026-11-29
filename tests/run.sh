#!/bin/sh
# Fresh test database + test server + tests. Expects a local PostgreSQL on /tmp:5433.
cd "$(dirname "$0")/.." || exit 1
q="psql -h /tmp -p 5433 -U postgres -v ON_ERROR_STOP=1 -q"
cp tests/stub.sql supabase/schema.sql /tmp/ && chmod 644 /tmp/stub.sql /tmp/schema.sql
$q -c "drop database if exists nsa" -c "create database nsa"
$q -c "drop role if exists anon" -c "drop role if exists authenticated"
$q -d nsa -f /tmp/stub.sql && $q -d nsa -f /tmp/schema.sql || exit 1
pkill -f tests/server.py; python3 tests/server.py > /tmp/server.log 2>&1 &
sleep 1; python3 tests/test.py
