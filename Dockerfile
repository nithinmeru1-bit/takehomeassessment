FROM node:22-alpine
WORKDIR /app
RUN apk add --no-cache openssl

COPY package.json package-lock.json* ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm install

COPY . .
RUN npx prisma generate --schema apps/api/prisma/schema.prisma
RUN npm run build

EXPOSE 4000 5173
