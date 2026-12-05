---
id: INC-002
title: Database connection pool exhausted after deploy
type: postmortem
tags: database,connections,pool,exhaustion,timeouts
synthetic: true
---
## Symptoms
Database connections rose from 30% to 100% of max_connections within 20 minutes. Requests began timing out waiting for a free connection and response time spiked past two seconds. Error rate reached 40%.
## Root cause
A code change opened a connection per request inside a loop and failed to release it on the error path (missing finally block). Leaked connections stayed idle-in-transaction until the pool was empty.
## Resolution
Killed idle-in-transaction sessions, rolled back the deploy, and fixed the release path using a context manager.
## Prevention
Set idle_in_transaction_session_timeout. Alert when connection usage passes 70% with an upward trend. Use a pooler such as PgBouncer and cap per-service pool size.
