# Étape 1 : construire l'application React
FROM node:22-alpine AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

# Aucune variable Supabase au build : la configuration est injectée
# au démarrage du conteneur (ConfigMap/Secret Kubernetes ou .env Compose).
RUN npm run build

# Étape 2 : servir l'application avec Nginx
FROM nginx:1.27-alpine

RUN apk upgrade --no-cache

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
COPY docker/40-runtime-env.sh /docker-entrypoint.d/40-runtime-env.sh

RUN chmod +x /docker-entrypoint.d/40-runtime-env.sh

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
