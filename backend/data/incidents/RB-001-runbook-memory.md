---
id: RB-001
title: Runbook: high or growing memory usage
type: runbook
tags: memory,leak,oom,runbook,heap,troubleshooting
synthetic: true
---
## Triage
Check whether memory grows steadily (leak) or in a sawtooth (normal garbage collection). Find the top processes by resident memory and compare with the last deploy time.
## Actions
Capture a heap dump or memory profile before restarting. Restart instances gradually behind the load balancer. Roll back the latest release if growth started right after it.
## Prevention
Set memory limits and restart policies, cap caches, and add a memory-slope alert.
