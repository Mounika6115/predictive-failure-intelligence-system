#!/bin/sh
set -eu

: "${PORT:=10000}"
: "${DATA_DIR:=/var/data}"

export PORT DATA_DIR
export DB_PATH="${DB_PATH:-${DATA_DIR}/metrics.db}"
export MODEL_PATH="${MODEL_PATH:-${DATA_DIR}/models/failure_model.joblib}"
export REPORT_PATH="${REPORT_PATH:-${DATA_DIR}/reports/evaluation.json}"
export VECTOR_DIR="${VECTOR_DIR:-${DATA_DIR}/vector}"
export LOG_DIR="${LOG_DIR:-${DATA_DIR}/logs}"

mkdir -p "$DATA_DIR" "$DATA_DIR/models" "$DATA_DIR/reports" "$VECTOR_DIR" "$LOG_DIR"

envsubst '${PORT}' \
    < /etc/nginx/templates/pfis.conf.template \
    > /etc/nginx/conf.d/default.conf

nginx -t
exec /usr/bin/supervisord -n -c /etc/supervisor/supervisord.conf
