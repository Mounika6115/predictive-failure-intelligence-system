---
id: INC-003
title: Traffic spike saturated CPU on web tier
type: postmortem
tags: cpu,saturation,traffic,spike,autoscaling,load
synthetic: true
---
## Symptoms
CPU climbed from 35% to 99% in under ten minutes during a marketing campaign. Response time grew sharply as requests queued. Health checks started failing and the load balancer removed nodes, which pushed more load onto the remaining nodes.
## Root cause
Autoscaling was configured with a slow cooldown and a high CPU target, so new instances arrived after saturation. A cascade followed when nodes were removed.
## Resolution
Manually scaled out, enabled request rate limiting, and shed non-critical traffic.
## Prevention
Scale on request rate and queue depth as well as CPU. Lower the CPU target to 60%. Load test for a 5x traffic burst before campaigns.
