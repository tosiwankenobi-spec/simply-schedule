# Chronos-V on Render: build the TanStack Start app with the Nitro node-server
# preset (Lovable's config defaults to cloudflare) and run it under Node.
FROM oven/bun:1 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
# Public Supabase config is baked into the client bundle at build time.
# Render passes service env vars to the Docker build as args with these names.
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL \
    VITE_SUPABASE_PUBLISHABLE_KEY=$VITE_SUPABASE_PUBLISHABLE_KEY \
    NITRO_PRESET=node-server
RUN bun run build

FROM node:22-slim
WORKDIR /app
COPY --from=build /app/.output ./.output
ENV NODE_ENV=production
CMD ["node", ".output/server/index.mjs"]
