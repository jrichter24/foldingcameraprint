# Folding Photo Camera Print v3.14 (browser-only) – serves the static files, e.g. on a NAS
FROM nginx:1.27-alpine
COPY . /usr/share/nginx/html
EXPOSE 80
