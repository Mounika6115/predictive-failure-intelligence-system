---
id: INC-005
title: Retry storm caused latency spiral
type: postmortem
tags: latency,retry,storm,cascade,timeouts,degradation
synthetic: true
---
## Symptoms
A slow downstream dependency made clients retry. CPU, database connections and memory all rose together while response time went from 100 ms to several seconds. The system never recovered by itself.
## Root cause
Clients retried immediately without backoff or jitter and there was no circuit breaker, so retries multiplied the load on an already slow dependency.
## Resolution
Disabled retries temporarily, opened circuit breakers, and shed load until the dependency recovered.
## Prevention
Use exponential backoff with jitter, retry budgets and circuit breakers. Alert when latency, CPU and connections rise together.
