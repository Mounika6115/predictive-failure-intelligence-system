#!/bin/sh
set -eu

: "${PORT:=8080}"
: "${PFIS_BACKEND_URL:?Set PFIS_BACKEND_URL to the private backend service URL}"
export PORT PFIS_BACKEND_URL

envsubst '${PORT} ${PFIS_BACKEND_URL}' \
    < /etc/nginx/templates/default.conf.template \
    > /etc/nginx/conf.d/default.conf

exec nginx -g 'daemon off;'
