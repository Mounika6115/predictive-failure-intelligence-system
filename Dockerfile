FROM node:22-alpine AS frontend-build

WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app \
    PFIS_AUTH_ENABLED=1 \
    PFIS_COOKIE_SECURE=1 \
    LLM_PROVIDER=none \
    DATA_DIR=/var/data \
    PORT=10000

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates gettext-base libgomp1 nginx supervisor \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/app ./app
COPY backend/data/incidents ./data/incidents
COPY --from=frontend-build /src/frontend/dist /usr/share/nginx/html
COPY deployment/nginx.conf.template /etc/nginx/templates/pfis.conf.template
COPY deployment/supervisord.conf /etc/supervisor/conf.d/pfis.conf
COPY deployment/entrypoint.sh /usr/local/bin/pfis-entrypoint
RUN chmod +x /usr/local/bin/pfis-entrypoint

EXPOSE 10000
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
    CMD ["python", "-c", "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:%s/health' % os.getenv('PORT', '10000'), timeout=4).read()"]

ENTRYPOINT ["/usr/local/bin/pfis-entrypoint"]
