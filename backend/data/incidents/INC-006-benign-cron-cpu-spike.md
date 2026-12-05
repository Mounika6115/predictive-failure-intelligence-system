---
id: INC-006
title: Benign CPU spikes from nightly batch job (not an incident)
type: note
tags: cpu,spike,benign,cron,batch,false positive
synthetic: true
---
## Symptoms
CPU jumped to 80-90% for a few minutes every night at the same time. Response time rose slightly but recovered. Memory and database connections stayed flat.
## Root cause
A scheduled batch job. No user impact and no trend of growth between runs.
## Resolution
None needed. Marked as expected behaviour.
## Prevention
Short CPU spikes that recover quickly and do not move memory, connections or latency are usually benign. Annotate scheduled jobs so they do not raise alerts.
