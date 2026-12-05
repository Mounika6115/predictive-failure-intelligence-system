---
id: RB-004
title: Runbook: disk usage growing
type: runbook
tags: disk,storage,logs,runbook,troubleshooting
synthetic: true
---
## Triage
Find the largest directories and files, and check which path is growing fastest. Logs, temp files, database WAL and backups are the usual suspects.
## Actions
Rotate and compress logs, remove temporary files, move backups off the host, and expand the volume if growth is legitimate.
## Prevention
Alert on projected time-to-full and keep log rotation enabled everywhere.
