---
id: RB-002
title: Runbook: database connections near the limit
type: runbook
tags: database,connections,pool,runbook,troubleshooting
synthetic: true
---
## Triage
List sessions by state. Many idle-in-transaction sessions point to a connection leak. Check pool size against max_connections and look at slow queries holding connections.
## Actions
Terminate idle-in-transaction sessions older than a few minutes, reduce per-service pool sizes, and put a pooler in front of the database.
## Prevention
Alert at 70% usage with an upward trend and set idle_in_transaction_session_timeout.
