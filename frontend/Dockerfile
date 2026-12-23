# syntax=docker/dockerfile:1

# Tahap pengembangan: `next dev` lewat volume Compose.
FROM node:22-alpine AS dev
WORKDIR /src
# Volume node_modules dan .next di Compose mewarisi kepemilikan folder ini,
# supaya npm dan Next.js bisa menulis sebagai user node.
RUN mkdir -p /src/node_modules /src/.next && chown -R node:node /src
USER node
EXPOSE 3000
CMD ["npm", "run", "dev", "--", "-H", "0.0.0.0", "-p", "3000"]

FROM node:22-alpine AS build
WORKDIR /src
ARG NEXT_PUBLIC_API_URL=http://localhost:8080
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# Membutuhkan output: "standalone" di next.config dan folder public/
# (boleh hanya berisi .gitkeep).
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
COPY --from=build /src/.next/standalone ./
COPY --from=build /src/.next/static ./.next/static
COPY --chown=node:node --from=build /src/public ./public
COPY entrypoint.sh /app/entrypoint.sh
RUN chmod +x /app/entrypoint.sh
USER node
EXPOSE 3000
ENTRYPOINT ["/app/entrypoint.sh"]
