---
id: RB-003
title: Runbook: high CPU and rising response time
type: runbook
tags: cpu,latency,saturation,traffic,runbook,troubleshooting
synthetic: true
---
## Triage
Compare request rate with CPU. If both rose together, it is load. If CPU rose without more traffic, look for a hot loop, a bad query or a noisy neighbour.
## Actions
Scale out, enable rate limiting, shed non-critical work, and profile the hottest endpoints.
## Prevention
Autoscale on request rate, keep CPU headroom below 70%, and load test regularly.
