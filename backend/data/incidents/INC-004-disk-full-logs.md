---
id: INC-004
title: Disk full due to unrotated debug logs
type: postmortem
tags: disk,full,logs,rotation,storage
synthetic: true
---
## Symptoms
Disk usage rose slowly but steadily to 99% over two days. The database then failed to write its WAL and the application returned errors. CPU and memory looked normal throughout.
## Root cause
Debug logging was left enabled after an investigation and log rotation was not configured for the new log path.
## Resolution
Deleted old logs, compressed archives, turned debug logging off, and configured logrotate with a size limit.
## Prevention
Alert on disk growth rate and projected time-to-full, not only on 90% usage. Keep log rotation in the base image.
