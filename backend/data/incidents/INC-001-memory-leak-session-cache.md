---
id: INC-001
title: Memory leak in session cache caused OOM kill
type: postmortem
tags: memory,leak,oom,heap,cache
synthetic: true
---
## Symptoms
Memory usage climbed steadily from 55% to 97% over about three hours after a release. Response time degraded as garbage collection pauses grew longer. The kernel finally killed the API process (out-of-memory) and the service restarted.
## Root cause
A new session cache stored user objects with no expiry and no maximum size. Every login added entries that were never evicted, so heap usage grew linearly with traffic.
## Resolution
Rolled back the release, restarted the instances one at a time, and added a TTL plus a size cap to the cache.
## Prevention
Alert on a sustained upward memory slope, not just a static threshold. Add heap-growth checks to load tests. Review every in-memory cache for eviction rules.
