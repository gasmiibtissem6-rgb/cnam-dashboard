# Étape 1 : construire l'application React
FROM node:22-alpine AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

# Aucune variable Supabase au build : la configuration est injectée
# au démarrage du conteneur (ConfigMap/Secret Kubernetes ou .env Compose).
RUN npm run build

# Étape 2 : servir l'application avec Nginx, sans privilèges root
# (image officielle nginx-unprivileged : utilisateur nginx, UID 101, port 8080)
FROM nginxinc/nginx-unprivileged:1.27-alpine

USER root
RUN apk upgrade --no-cache

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build --chown=101:101 /app/dist /usr/share/nginx/html
COPY --chmod=755 docker/40-runtime-env.sh /docker-entrypoint.d/40-runtime-env.sh

# env.js est généré au démarrage : le dossier web doit appartenir à l'utilisateur non root
RUN chown -R 101:101 /usr/share/nginx/html

USER 101

EXPOSE 8080

CMD ["nginx", "-g", "daemon off;"]
