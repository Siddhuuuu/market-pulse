#!/bin/bash
# monitor_resources.sh — run this in a SECOND terminal while the stress test runs,
# to watch container resource usage live and catch any container getting overwhelmed.

echo "Watching container resources — Ctrl+C to stop"
echo "Run this alongside the load test, not instead of it."
echo ""

docker stats \
  marketpulse-api-1 \
  marketpulse-worker-1 \
  marketpulse-postgres-1 \
  marketpulse-redis-1 \
  --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.NetIO}}"
